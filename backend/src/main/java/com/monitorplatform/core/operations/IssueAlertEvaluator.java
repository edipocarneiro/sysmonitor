package com.monitorplatform.core.operations;

import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class IssueAlertEvaluator {
    private final MonitorWorkerProperties worker;private final JdbcTemplate jdbc;private final IncidentService incidents;
    public IssueAlertEvaluator(MonitorWorkerProperties worker,JdbcTemplate jdbc,IncidentService incidents){this.worker=worker;this.jdbc=jdbc;this.incidents=incidents;}
    @Scheduled(fixedDelayString="${app.alert-worker.issue-evaluation-delay:60s}")
    public void evaluate(){if(!worker.isEnabled())return;List<IssueSignal> active=jdbc.query("""
            SELECT DISTINCT i.id,i.organization_id,i.system_id,i.title,i.retained_occurrences
            FROM issues i JOIN alert_rules r ON r.organization_id=i.organization_id
              AND r.source_type='ISSUE' AND r.enabled=TRUE AND i.retained_occurrences>=r.minimum_occurrences
            WHERE i.status='OPEN'
            """,(rs,row)->new IssueSignal(rs.getObject("id",UUID.class),rs.getObject("organization_id",UUID.class),rs.getObject("system_id",UUID.class),rs.getString("title"),rs.getInt("retained_occurrences")));
        for(IssueSignal issue:active)incidents.signal(issue.organizationId(),issue.systemId(),"ISSUE:"+issue.id(),AlertService.SourceType.ISSUE,issue.id(),IncidentService.Severity.ERROR,"Volume de erros: "+issue.title(),true,issue.occurrences()+" ocorrências retidas atingiram o limite de alerta.",issue.occurrences());
        List<IssueSignal> recovered=jdbc.query("""
            SELECT i.source_id id,i.organization_id,i.system_id,i.title,0 retained_occurrences
            FROM incidents i LEFT JOIN issues e ON e.id=i.source_id AND e.organization_id=i.organization_id
            WHERE i.source_type='ISSUE' AND i.status IN ('OPEN','ACKNOWLEDGED') AND (e.id IS NULL OR e.status<>'OPEN')
            """,(rs,row)->new IssueSignal(rs.getObject("id",UUID.class),rs.getObject("organization_id",UUID.class),rs.getObject("system_id",UUID.class),rs.getString("title"),0));
        for(IssueSignal issue:recovered)incidents.signal(issue.organizationId(),issue.systemId(),"ISSUE:"+issue.id(),AlertService.SourceType.ISSUE,issue.id(),IncidentService.Severity.ERROR,issue.title(),false,"O agrupamento de erros foi resolvido.");
    }
    private record IssueSignal(UUID id,UUID organizationId,UUID systemId,String title,int occurrences){}
}
