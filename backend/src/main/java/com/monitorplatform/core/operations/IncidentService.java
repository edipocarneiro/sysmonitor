package com.monitorplatform.core.operations;

import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class IncidentService {
    private final JdbcTemplate jdbc; private final AlertService alerts;
    public IncidentService(JdbcTemplate jdbc,AlertService alerts){this.jdbc=jdbc;this.alerts=alerts;}

    @Transactional
    public IncidentView signal(UUID org,UUID systemId,String problemKey,AlertService.SourceType sourceType,
            UUID sourceId,Severity severity,String title,boolean active,String message){
        return signal(org,systemId,problemKey,sourceType,sourceId,severity,title,active,message,1);
    }
    @Transactional
    public IncidentView signal(UUID org,UUID systemId,String problemKey,AlertService.SourceType sourceType,
            UUID sourceId,Severity severity,String title,boolean active,String message,int occurrenceCount){
        return signal(org, systemId, problemKey, sourceType, sourceId, severity, title, active, message,
                occurrenceCount, null);
    }

    @Transactional
    public IncidentView signal(UUID org, UUID systemId, String problemKey, AlertService.SourceType sourceType,
            UUID sourceId, Severity severity, String title, boolean active, String message, int occurrenceCount,
            UUID evidenceEventId) {
        List<IncidentView> current=jdbc.query("SELECT * FROM incidents WHERE organization_id=? AND problem_key=? AND status IN ('OPEN','ACKNOWLEDGED') FOR UPDATE",this::incident,org,problemKey);
        if(active){
            if (!current.isEmpty()) {
                IncidentView incident = current.getFirst();
                alerts.evaluate(org, incident.id(), problemKey, sourceType, false, title,
                        incidentAlertMessage(incident, message), occurrenceCount);
                return incident;
            }
            UUID id=UuidV7.randomUuid();int inserted=jdbc.update("INSERT INTO incidents(id,organization_id,system_id,problem_key,source_type,source_id,severity,title) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                    id,org,systemId,problemKey,sourceType.name(),sourceId,severity.name(),title);
            IncidentView incident=inserted==1?detail(org,id).incident():jdbc.query("SELECT * FROM incidents WHERE organization_id=? AND problem_key=? AND status IN ('OPEN','ACKNOWLEDGED')",this::incident,org,problemKey).getFirst();
            if (inserted == 1) {
                addEvent(org, incident.id(), "OPENED", message, null, evidenceEventId);
                alerts.evaluate(org, incident.id(), problemKey, sourceType, false, title,
                        incidentAlertMessage(incident, message), occurrenceCount);
            }
            return incident;
        }
        if(current.isEmpty())return null;
        IncidentView incident=current.getFirst();jdbc.update("UPDATE incidents SET status='RESOLVED',resolved_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?",org,incident.id());
        addEvent(org,incident.id(),"RECOVERED",message,null);alerts.evaluate(org,incident.id(),problemKey,sourceType,true,"Recuperado: "+title,message);
        return detail(org,incident.id()).incident();
    }

    private static String incidentAlertMessage(IncidentView incident, String message) {
        if (incident.sourceType() != AlertService.SourceType.LOGIN_FAILURE) return message;
        String target = "/operations?tab=incidents";
        return message.replace(target, target + "&incident=" + incident.id());
    }

    public enum Order { STATUS, PRIORITY, NEWEST, OLDEST }

    @Transactional(readOnly = true)
    public IncidentPage list(UUID org, Status status, Severity severity, UUID systemId,
            String query, boolean active, Order order, int page, int size) {
        String where = " FROM incidents WHERE organization_id=?";
        List<Object> args = new ArrayList<>(List.of(org));
        if (active) where += " AND status IN ('OPEN','ACKNOWLEDGED')";
        if (status != null) { where += " AND status=?"; args.add(status.name()); }
        if (severity != null) { where += " AND severity=?"; args.add(severity.name()); }
        if (systemId != null) { where += " AND system_id=?"; args.add(systemId); }
        if (!query.isBlank()) {
            where += " AND strpos(lower(title), lower(?)) > 0";
            args.add(query.trim());
        }
        String ordering = switch (order) {
            case STATUS -> "CASE status WHEN 'OPEN' THEN 0 WHEN 'ACKNOWLEDGED' THEN 1 ELSE 2 END, started_at DESC";
            case PRIORITY -> "CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'ERROR' THEN 1 ELSE 2 END, started_at ASC";
            case NEWEST -> "started_at DESC";
            case OLDEST -> "started_at ASC";
        };
        long total = jdbc.queryForObject("SELECT count(*)" + where, Long.class, args.toArray());
        args.add(size);
        args.add((long) page * size);
        var rows = jdbc.query("SELECT *" + where + " ORDER BY " + ordering + ", id LIMIT ? OFFSET ?",
                this::incident, args.toArray());
        return new IncidentPage(rows, page, size, total, (int) Math.ceil((double) total / size));
    }

    @Transactional(readOnly = true)
    public IncidentPage activeOnServer(UUID org, UUID server, int page, int size) {
        String source = """
                FROM incidents i WHERE i.organization_id=? AND i.status IN ('OPEN','ACKNOWLEDGED')
                AND EXISTS (
                    SELECT 1 FROM environment_deployments d
                    JOIN environments e ON e.id=d.environment_id AND e.organization_id=d.organization_id
                    WHERE d.organization_id=i.organization_id AND d.server_id=? AND e.system_id=i.system_id
                    AND (EXISTS (SELECT 1 FROM heartbeat_monitors m WHERE i.source_type='HEARTBEAT' AND m.organization_id=i.organization_id AND m.id=i.source_id AND m.environment_id=e.id)
                      OR EXISTS (SELECT 1 FROM http_monitors m WHERE i.source_type='HTTP_MONITOR' AND m.organization_id=i.organization_id AND m.id=i.source_id AND m.environment_id=e.id)
                      OR EXISTS (SELECT 1 FROM tcp_monitors m WHERE i.source_type='TCP_MONITOR' AND m.organization_id=i.organization_id AND m.id=i.source_id AND m.environment_id=e.id)))
                """;
        long total = jdbc.queryForObject("SELECT count(*) " + source, Long.class, org, server);
        var content = jdbc.query("SELECT i.* " + source
                + " ORDER BY CASE i.severity WHEN 'CRITICAL' THEN 0 WHEN 'ERROR' THEN 1 ELSE 2 END,i.started_at DESC,i.id LIMIT ? OFFSET ?",
                this::incident, org, server, size, (long)page * size);
        return new IncidentPage(content, page, size, total, (int)Math.ceil((double)total / size));
    }

    @Transactional(readOnly=true)
    public Detail detail(UUID org,UUID id){IncidentView incident=jdbc.query("SELECT * FROM incidents WHERE organization_id=? AND id=?",this::incident,org,id).stream().findFirst().orElseThrow(this::notFound);List<TimelineEvent> timeline=jdbc.query("SELECT * FROM incident_events WHERE organization_id=? AND incident_id=? ORDER BY occurred_at,id",this::event,org,id);return new Detail(incident,timeline);}
    @Transactional
    public Detail changeStatus(UUID org,UUID id,Status status,String cause,UUID actor){IncidentView incident=jdbc.query("SELECT * FROM incidents WHERE organization_id=? AND id=? FOR UPDATE", this::incident, org, id)
            .stream().findFirst().orElseThrow(this::notFound);
        if(status==Status.ACKNOWLEDGED && incident.status()==Status.ACKNOWLEDGED) return detail(org,id);
        if(status==Status.OPEN)throw new ApiException(HttpStatus.BAD_REQUEST,"incident_reopen_unsupported","Uma recorrência cria um novo incidente.");if(incident.status()==Status.RESOLVED)throw new ApiException(HttpStatus.CONFLICT,"incident_already_resolved","O incidente já está resolvido.");if(status==Status.ACKNOWLEDGED){jdbc.update("UPDATE incidents SET status='ACKNOWLEDGED',acknowledged_at=CURRENT_TIMESTAMP,cause=COALESCE(?,cause),updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?",blank(cause),org,id);addEvent(org,id,"ACKNOWLEDGED","Incidente reconhecido pelo operador.",actor);}else{jdbc.update("UPDATE incidents SET status='RESOLVED',resolved_at=CURRENT_TIMESTAMP,cause=COALESCE(?,cause),updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?",blank(cause),org,id);addEvent(org,id,"RESOLVED","Incidente resolvido manualmente.",actor);alerts.evaluate(org,id,incident.problemKey(),incident.sourceType(),true,"Resolvido: "+incident.title(),"Incidente resolvido manualmente.");}return detail(org,id);}
    private void addEvent(UUID org, UUID incident, String type, String message, UUID actor) {
        addEvent(org, incident, type, message, actor, null);
    }

    private void addEvent(UUID org, UUID incident, String type, String message, UUID actor, UUID evidenceEventId) {
        jdbc.update("""
                INSERT INTO incident_events(id,organization_id,incident_id,type,message,actor_user_id,evidence_event_id)
                VALUES(?,?,?,?,?,?,?)
                """, UuidV7.randomUuid(), org, incident, type, message.substring(0, Math.min(1000, message.length())),
                actor, evidenceEventId);
    }
    private IncidentView incident(ResultSet rs,int row)throws SQLException{return new IncidentView(rs.getObject("id",UUID.class),rs.getObject("system_id",UUID.class),rs.getString("problem_key"),AlertService.SourceType.valueOf(rs.getString("source_type")),rs.getObject("source_id",UUID.class),Severity.valueOf(rs.getString("severity")),rs.getString("title"),Status.valueOf(rs.getString("status")),rs.getString("cause"),instant(rs,"started_at"),instant(rs,"acknowledged_at"),instant(rs,"resolved_at"),instant(rs,"updated_at"));}
    private TimelineEvent event(ResultSet rs,int row)throws SQLException{return new TimelineEvent(rs.getObject("id",UUID.class),rs.getString("type"),rs.getString("message"),rs.getObject("actor_user_id",UUID.class),instant(rs,"occurred_at"),rs.getObject("evidence_event_id",UUID.class));}
    private Instant instant(ResultSet rs,String column)throws SQLException{var value=rs.getTimestamp(column);return value==null?null:value.toInstant();}
    private String blank(String value){return value==null||value.isBlank()?null:value.trim().substring(0,Math.min(1000,value.trim().length()));}
    private ApiException notFound(){return new ApiException(HttpStatus.NOT_FOUND,"incident_not_found","Incidente não encontrado.");}
    public enum Severity{WARNING,ERROR,CRITICAL} public enum Status{OPEN,ACKNOWLEDGED,RESOLVED}
    public record IncidentView(UUID id,UUID systemId,String problemKey,AlertService.SourceType sourceType,UUID sourceId,Severity severity,String title,Status status,String cause,Instant startedAt,Instant acknowledgedAt,Instant resolvedAt,Instant updatedAt){}
    public record TimelineEvent(UUID id,String type,String message,UUID actorUserId,Instant occurredAt,UUID evidenceEventId){}
    public record Detail(IncidentView incident,List<TimelineEvent> timeline){}
    public record IncidentPage(List<IncidentView> content,int number,int size,long totalElements,int totalPages){}
}
