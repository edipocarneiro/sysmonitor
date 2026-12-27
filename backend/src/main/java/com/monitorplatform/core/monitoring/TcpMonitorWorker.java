package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.operations.*;
import jakarta.annotation.PreDestroy;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class TcpMonitorWorker {
    private static final Logger LOGGER=LoggerFactory.getLogger(TcpMonitorWorker.class);
    private final MonitorWorkerProperties properties;private final JdbcTemplate jdbc;private final TcpMonitorService service;private final TcpMonitorExecutor executor;private final TcpMonitorHistoryWriter history;private final IncidentService incidents;private final ThreadPoolExecutor pool;
    public TcpMonitorWorker(MonitorWorkerProperties properties,JdbcTemplate jdbc,TcpMonitorService service,TcpMonitorExecutor executor,TcpMonitorHistoryWriter history,IncidentService incidents){this.properties=properties;this.jdbc=jdbc;this.service=service;this.executor=executor;this.history=history;this.incidents=incidents;this.pool=new ThreadPoolExecutor(properties.getThreads(),properties.getThreads(),0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<>(properties.getQueueCapacity()),new ThreadPoolExecutor.AbortPolicy());}
    @Scheduled(fixedDelayString="${app.monitor-worker.poll-delay:5s}")public void poll(){if(!properties.isEnabled())return;for(Claimed claimed:claim()){try{pool.execute(()->run(claimed));}catch(RejectedExecutionException exception){release(claimed.id());LOGGER.warn("TCP monitor queue is full");}}}
    private List<Claimed> claim(){return jdbc.query("""
            WITH due AS (SELECT id FROM tcp_monitors WHERE enabled=TRUE AND next_run_at<=CURRENT_TIMESTAMP AND (lease_until IS NULL OR lease_until<CURRENT_TIMESTAMP) ORDER BY next_run_at LIMIT ? FOR UPDATE SKIP LOCKED)
            UPDATE tcp_monitors m SET lease_owner=?,lease_until=CURRENT_TIMESTAMP+INTERVAL '30 seconds' FROM due WHERE m.id=due.id RETURNING m.id,m.organization_id
            """,(rs,row)->new Claimed(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class)),properties.getClaimLimit(),properties.getWorkerId());}
    private void run(Claimed claimed){TcpMonitorService.View monitor;try{monitor=service.detail(claimed.organizationId(),claimed.id());}catch(RuntimeException exception){release(claimed.id());return;}if(!monitor.enabled()){release(claimed.id());return;}var result=executor.execute(monitor);Instant checked=Instant.now();var transition=service.complete(claimed.id(),result,checked);history.write(claimed.organizationId(),monitor,result,checked);if(transition==null)return;if(transition.current()==MonitorState.DOWN&&transition.previous()!=MonitorState.DOWN)incidents.signal(transition.organizationId(),transition.systemId(),"TCP:"+transition.monitorId(),AlertService.SourceType.TCP_MONITOR,transition.monitorId(),IncidentService.Severity.CRITICAL,"Monitor TCP indisponível: "+transition.name(),true,"A conexão TCP falhou após três tentativas confirmadas ("+result.result()+").");else if(transition.previous()==MonitorState.DOWN&&transition.current()==MonitorState.UP)incidents.signal(transition.organizationId(),transition.systemId(),"TCP:"+transition.monitorId(),AlertService.SourceType.TCP_MONITOR,transition.monitorId(),IncidentService.Severity.CRITICAL,"Monitor TCP indisponível: "+transition.name(),false,"A conexão TCP foi restabelecida após duas leituras bem-sucedidas.");}
    private void release(UUID id){jdbc.update("UPDATE tcp_monitors SET lease_owner=NULL,lease_until=NULL WHERE id=?",id);}@PreDestroy void shutdown(){pool.shutdownNow();}private record Claimed(UUID id,UUID organizationId){}
}
