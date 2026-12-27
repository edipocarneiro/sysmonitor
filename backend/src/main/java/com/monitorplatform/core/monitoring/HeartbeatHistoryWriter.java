package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.events.*;
import com.monitorplatform.core.shared.UuidV7;
import java.time.Instant;
import java.util.*;
import org.slf4j.*;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

@Component
public class HeartbeatHistoryWriter {
    private static final Logger LOGGER=LoggerFactory.getLogger(HeartbeatHistoryWriter.class);
    private final ClickHouseProperties properties;private final ClickHouseClient client;private final ObjectMapper mapper;
    public HeartbeatHistoryWriter(ClickHouseProperties properties,ClickHouseClient client,ObjectMapper mapper){this.properties=properties;this.client=client;this.mapper=mapper;}
    public void write(UUID org,UUID monitor,Instant timestamp){if(!properties.isEnabled())return;Map<String,Object> row=new LinkedHashMap<>();row.put("id",UuidV7.randomUuid());row.put("organization_id",org);row.put("monitor_id",monitor);row.put("timestamp",timestamp.toString());try{client.insertJsonEachRow("INSERT INTO "+database()+".heartbeat_receipts FORMAT JSONEachRow",mapper.writeValueAsString(row),false,null);}catch(JacksonException|ClickHouseClient.ClickHouseUnavailableException exception){LOGGER.warn("Heartbeat history unavailable; current state remains recorded");}}
    private String database(){String value=properties.getDatabase();if(value==null||!value.matches("[A-Za-z_][A-Za-z0-9_]*"))throw new IllegalStateException("Invalid database");return value;}
}
