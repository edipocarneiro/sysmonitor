package com.monitorplatform.core.monitoring;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.operations.*;
import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HeartbeatService {
    private final JdbcTemplate jdbc;private final MonitoredSystemRepository systems;private final EnvironmentRepository environments;
    private final SecureTokenService tokens;private final HeartbeatHistoryWriter history;private final IncidentService incidents;
    public HeartbeatService(JdbcTemplate jdbc,MonitoredSystemRepository systems,EnvironmentRepository environments,SecureTokenService tokens,HeartbeatHistoryWriter history,IncidentService incidents){this.jdbc=jdbc;this.systems=systems;this.environments=environments;this.tokens=tokens;this.history=history;this.incidents=incidents;}
    @Transactional(readOnly=true)
    public PageResult list(UUID org,State state,int page,int size){return list(org,null,state,page,size);}
    @Transactional(readOnly=true)
    public PageResult list(UUID org,UUID systemId,State state,int page,int size){if(systemId!=null)systems.findByIdAndOrganizationId(systemId,org).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"system_not_found","Sistema não encontrado."));String systemClause=systemId==null?"":" AND system_id=?";String stateClause=state==null?"":" AND state=?";List<Object> args=new ArrayList<>(List.of(org));if(systemId!=null)args.add(systemId);if(state!=null)args.add(state.name());String clause=systemClause+stateClause;long total=jdbc.queryForObject("SELECT count(*) FROM heartbeat_monitors WHERE organization_id=?"+clause,Long.class,args.toArray());args.add(size);args.add((long)page*size);List<View> content=jdbc.query("SELECT * FROM heartbeat_monitors WHERE organization_id=?"+clause+" ORDER BY name LIMIT ? OFFSET ?",this::view,args.toArray());return new PageResult(content,page,size,total,(int)Math.ceil((double)total/size));}
    @Transactional(readOnly=true) public View detail(UUID org,UUID id){return jdbc.query("SELECT * FROM heartbeat_monitors WHERE organization_id=? AND id=?",this::view,org,id).stream().findFirst().orElseThrow(this::notFound);}
    @Transactional
    public Created create(UUID org,Input input){validateOwnership(org,input.systemId(),input.environmentId());validate(input);UUID id=UuidV7.randomUuid();String raw=rawToken(org);jdbc.update("INSERT INTO heartbeat_monitors(id,organization_id,system_id,environment_id,name,token_hash,token_hint,expected_interval_seconds,grace_period_seconds,enabled) VALUES(?,?,?,?,?,?,?,?,?,?)",id,org,input.systemId(),input.environmentId(),input.name().trim(),tokens.hash(raw),hint(raw),input.expectedIntervalSeconds(),input.gracePeriodSeconds(),input.enabled());return new Created(detail(org,id),raw,"/api/v1/heartbeat");}
    @Transactional
    public View update(UUID org,UUID id,Input input){View current=detail(org,id);if(!current.systemId().equals(input.systemId())||!current.environmentId().equals(input.environmentId()))throw new ApiException(HttpStatus.CONFLICT,"monitor_scope_immutable","Sistema e ambiente do heartbeat não podem ser alterados.");validate(input);jdbc.update("UPDATE heartbeat_monitors SET name=?,expected_interval_seconds=?,grace_period_seconds=?,enabled=?,state=CASE WHEN ? THEN state ELSE 'UNKNOWN' END,updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?",input.name().trim(),input.expectedIntervalSeconds(),input.gracePeriodSeconds(),input.enabled(),input.enabled(),org,id);return detail(org,id);}
    @Transactional
    public Created rotate(UUID org,UUID id){detail(org,id);String raw=rawToken(org);jdbc.update("UPDATE heartbeat_monitors SET token_hash=?,token_hint=?,updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?",tokens.hash(raw),hint(raw),org,id);return new Created(detail(org,id),raw,"/api/v1/heartbeat");}
    @Transactional public void delete(UUID org,UUID id){if(jdbc.update("DELETE FROM heartbeat_monitors WHERE organization_id=? AND id=?",org,id)!=1)throw notFound();}
    @Transactional
    public Receipt receive(String raw) {
        return receiveSignal(raw, null, null);
    }

    @Transactional
    public Receipt receivePower(String raw, boolean powerPresent, BigDecimal volts) {
        return receiveSignal(raw, powerPresent, volts);
    }

    private Receipt receiveSignal(String raw, Boolean powerPresent, BigDecimal volts) {
        UUID org = organization(raw);
        Row row = jdbc.query(
                "SELECT * FROM heartbeat_monitors WHERE organization_id=? AND token_hash=? AND enabled=TRUE FOR UPDATE",
                this::row, org, tokens.hash(raw)).stream().findFirst().orElseThrow(this::unauthorized);
        if (powerPresent != null && !row.powerMonitor()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "power_monitor_required",
                    "O token não pertence a um monitor de energia.");
        }
        Instant now = Instant.now();
        jdbc.update("UPDATE heartbeat_monitors SET state='OK',last_received_at=?,updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?",
                Timestamp.from(now), org, row.id());
        history.write(org, row.id(), now);
        if (row.state() == State.MISSING) {
            incidents.signal(org, row.systemId(), "HEARTBEAT:" + row.id(), row.alertSource(),
                    row.id(), IncidentService.Severity.CRITICAL, "Heartbeat ausente: " + row.name(),
                    false, "Heartbeat recebido; rotina voltou ao intervalo esperado.");
        }
        if (powerPresent != null) {
            String reading = volts.setScale(2, RoundingMode.UNNECESSARY).toPlainString().replace('.', ',');
            String event = powerPresent ? "Retorno de energia" : "Falta de energia";
            incidents.signal(org, row.systemId(), "POWER:" + row.id(), AlertService.SourceType.POWER,
                    row.id(), IncidentService.Severity.CRITICAL,
                    event + " — tensão lida: " + reading + " V", !powerPresent,
                    "Tensão medida na rede AC: " + reading + " V.");
        }
        return new Receipt(row.id(), now, State.OK, powerPresent);
    }
    @Transactional
    public int evaluateDue(){Instant now=Instant.now();List<Row> rows=jdbc.query("SELECT * FROM heartbeat_monitors WHERE enabled=TRUE ORDER BY updated_at LIMIT 500 FOR UPDATE SKIP LOCKED",this::row);int changed=0;for(Row row:rows){Instant base=row.lastReceivedAt()==null?row.createdAt():row.lastReceivedAt();Instant late=base.plusSeconds(row.expectedIntervalSeconds());Instant missing=late.plusSeconds(row.gracePeriodSeconds());State next=now.isAfter(missing)?State.MISSING:now.isAfter(late)?State.LATE:row.lastReceivedAt()==null?State.UNKNOWN:State.OK;if(next==row.state())continue;changed++;jdbc.update("UPDATE heartbeat_monitors SET state=?,last_late_at=CASE WHEN ?='LATE' THEN CURRENT_TIMESTAMP ELSE last_late_at END,last_missing_at=CASE WHEN ?='MISSING' THEN CURRENT_TIMESTAMP ELSE last_missing_at END,updated_at=CURRENT_TIMESTAMP WHERE id=?",next.name(),next.name(),next.name(),row.id());if(next==State.MISSING)incidents.signal(row.organizationId(),row.systemId(),"HEARTBEAT:"+row.id(),row.alertSource(),row.id(),IncidentService.Severity.CRITICAL,"Heartbeat ausente: "+row.name(),true,"Nenhum sinal foi recebido dentro do intervalo e período de tolerância.");else if(row.state()==State.MISSING)incidents.signal(row.organizationId(),row.systemId(),"HEARTBEAT:"+row.id(),row.alertSource(),row.id(),IncidentService.Severity.CRITICAL,"Heartbeat ausente: "+row.name(),false,"Heartbeat voltou ao intervalo esperado.");}return changed;}
    private void validate(Input input){if(input.name()==null||input.name().isBlank()||input.expectedIntervalSeconds()<60||input.expectedIntervalSeconds()>2592000||input.gracePeriodSeconds()<0||input.gracePeriodSeconds()>604800)throw new ApiException(HttpStatus.BAD_REQUEST,"invalid_heartbeat_monitor","Informe nome, intervalo e tolerância válidos.");}
    private void validateOwnership(UUID org,UUID systemId,UUID environmentId){MonitoredSystem system=systems.findByIdAndOrganizationId(systemId,org).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"system_not_found","Sistema não encontrado."));Environment env=environments.findByIdAndOrganizationIdAndSystemId(environmentId,org,systemId).orElseThrow(()->new ApiException(HttpStatus.NOT_FOUND,"environment_not_found","Ambiente não encontrado."));if(system.getStatus()==SystemStatus.ARCHIVED||!env.isEnabled())throw new ApiException(HttpStatus.CONFLICT,"monitor_scope_inactive","Use um sistema e ambiente ativos.");}
    private String rawToken(UUID org){return "hb_"+org+"."+tokens.generate();}private String hint(String raw){return raw.substring(raw.length()-8);}
    private UUID organization(String raw){if(raw==null||raw.length()>256||!raw.startsWith("hb_"))throw unauthorized();String[] parts=raw.substring(3).split("\\.",-1);if(parts.length!=2||parts[1].length()<32)throw unauthorized();try{return UUID.fromString(parts[0]);}catch(IllegalArgumentException exception){throw unauthorized();}}
    private View view(ResultSet rs,int row)throws SQLException{return new View(rs.getObject("id",UUID.class),rs.getObject("system_id",UUID.class),rs.getObject("environment_id",UUID.class),rs.getString("name"),rs.getString("token_hint"),rs.getInt("expected_interval_seconds"),rs.getInt("grace_period_seconds"),rs.getBoolean("enabled"),State.valueOf(rs.getString("state")),instant(rs,"last_received_at"),instant(rs,"last_late_at"),instant(rs,"last_missing_at"),instant(rs,"created_at"),instant(rs,"updated_at"));}
    private Row row(ResultSet rs,int index)throws SQLException{return new Row(rs.getObject("id",UUID.class),rs.getObject("organization_id",UUID.class),rs.getObject("system_id",UUID.class),rs.getString("name"),rs.getInt("expected_interval_seconds"),rs.getInt("grace_period_seconds"),State.valueOf(rs.getString("state")),instant(rs,"last_received_at"),instant(rs,"created_at"),rs.getBoolean("power_monitor"));}
    private Instant instant(ResultSet rs,String column)throws SQLException{var value=rs.getTimestamp(column);return value==null?null:value.toInstant();}
    private ApiException notFound(){return new ApiException(HttpStatus.NOT_FOUND,"heartbeat_monitor_not_found","Heartbeat não encontrado.");}private ApiException unauthorized(){return new ApiException(HttpStatus.UNAUTHORIZED,"heartbeat_token_invalid","Token de heartbeat inválido.");}
    public enum State{OK,LATE,MISSING,UNKNOWN}public record Input(UUID systemId,UUID environmentId,String name,int expectedIntervalSeconds,int gracePeriodSeconds,boolean enabled){}public record View(UUID id,UUID systemId,UUID environmentId,String name,String tokenHint,int expectedIntervalSeconds,int gracePeriodSeconds,boolean enabled,State state,Instant lastReceivedAt,Instant lastLateAt,Instant lastMissingAt,Instant createdAt,Instant updatedAt){}public record Created(View monitor,String token,String endpoint){}public record Receipt(UUID monitorId, Instant receivedAt, State state,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean reportedPowerPresent) {
        public Receipt(UUID monitorId, Instant receivedAt, State state) {
            this(monitorId, receivedAt, state, null);
        }
    }public record PageResult(List<View> content,int number,int size,long totalElements,int totalPages){}private record Row(UUID id,UUID organizationId,UUID systemId,String name,int expectedIntervalSeconds,int gracePeriodSeconds,State state, Instant lastReceivedAt, Instant createdAt, boolean powerMonitor) {
        AlertService.SourceType alertSource() {
            return powerMonitor ? AlertService.SourceType.POWER : AlertService.SourceType.HEARTBEAT;
        }
    }
}
