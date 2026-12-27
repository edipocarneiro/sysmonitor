package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.events.*;
import com.monitorplatform.core.web.*;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.*;

@Service
public class OperationalHistoryService {
    private final TcpMonitorService tcp;private final HeartbeatService heartbeats;private final ClickHouseProperties properties;private final ClickHouseClient client;private final ObjectMapper mapper;
    public OperationalHistoryService(TcpMonitorService tcp,HeartbeatService heartbeats,ClickHouseProperties properties,ClickHouseClient client,ObjectMapper mapper){this.tcp=tcp;this.heartbeats=heartbeats;this.properties=properties;this.client=client;this.mapper=mapper;}
    public TcpHistory tcp(UUID org,UUID id,int size){validateSize(size);tcp.detail(org,id);ensure();String sql="""
            SELECT toString(id) execution_uuid,toUnixTimestamp64Milli(timestamp) timestamp_ms,status,response_time_ms,result,error
            FROM %s.tcp_monitor_executions WHERE organization_id={organizationId:UUID} AND monitor_id={monitorId:UUID}
            ORDER BY timestamp DESC,id DESC LIMIT %d FORMAT JSONEachRow
            """.formatted(database(),size);try{String body=client.query(sql,Map.of("organizationId",org.toString(),"monitorId",id.toString()),properties.getRequestTimeout());List<TcpExecution> values=new ArrayList<>();for(String line:body.lines().filter(v->!v.isBlank()).toList()){JsonNode n=mapper.readTree(line);values.add(new TcpExecution(UUID.fromString(n.get("execution_uuid").asText()),Instant.ofEpochMilli(n.get("timestamp_ms").asLong()),n.get("status").asText(),n.get("response_time_ms").asInt(),n.get("result").asText(),text(n,"error")));}return new TcpHistory(Instant.now(),values);}catch(RuntimeException exception){if(exception instanceof ApiException api)throw api;throw unavailable();}}
    public HeartbeatHistory heartbeat(UUID org,UUID id,int size){validateSize(size);heartbeats.detail(org,id);ensure();String sql="""
            SELECT toString(id) receipt_uuid,toUnixTimestamp64Milli(timestamp) timestamp_ms
            FROM %s.heartbeat_receipts WHERE organization_id={organizationId:UUID} AND monitor_id={monitorId:UUID}
            ORDER BY timestamp DESC,id DESC LIMIT %d FORMAT JSONEachRow
            """.formatted(database(),size);try{String body=client.query(sql,Map.of("organizationId",org.toString(),"monitorId",id.toString()),properties.getRequestTimeout());List<HeartbeatReceipt> values=new ArrayList<>();for(String line:body.lines().filter(v->!v.isBlank()).toList()){JsonNode n=mapper.readTree(line);values.add(new HeartbeatReceipt(UUID.fromString(n.get("receipt_uuid").asText()),Instant.ofEpochMilli(n.get("timestamp_ms").asLong())));}return new HeartbeatHistory(Instant.now(),values);}catch(RuntimeException exception){if(exception instanceof ApiException api)throw api;throw unavailable();}}
    private void validateSize(int size){if(size<1||size>20)throw new ApiException(HttpStatus.BAD_REQUEST,"monitor_history_size_invalid","A quantidade de leituras deve estar entre 1 e 20.");}private void ensure(){if(!properties.isEnabled())throw unavailable();}private RetryableApiException unavailable(){return new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,"monitor_history_unavailable","Histórico operacional temporariamente indisponível.",5);}private String database(){String value=properties.getDatabase();if(value==null||!value.matches("[A-Za-z_][A-Za-z0-9_]*"))throw new IllegalStateException("Invalid database");return value;}private String text(JsonNode node,String field){JsonNode value=node.get(field);return value==null||value.isNull()?null:value.asText();}
    public record TcpHistory(Instant generatedAt,List<TcpExecution> executions){}public record TcpExecution(UUID id,Instant timestamp,String status,int responseTimeMs,String result,String error){}public record HeartbeatHistory(Instant generatedAt,List<HeartbeatReceipt> receipts){}public record HeartbeatReceipt(UUID id,Instant timestamp){}
}
