package com.monitorplatform.core.web;

import com.monitorplatform.core.operations.*;
import com.monitorplatform.core.security.*;
import com.monitorplatform.core.tenant.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}")
public class OperationsController {
    private final TenantAccessService access;private final IncidentService incidents;private final AlertService alerts;private final AuditService audit;
    public OperationsController(TenantAccessService access,IncidentService incidents,AlertService alerts,AuditService audit){this.access=access;this.incidents=incidents;this.alerts=alerts;this.audit=audit;}
    @GetMapping("/incidents")
    IncidentService.IncidentPage incidents(@PathVariable String slug,
            @RequestParam(required=false) IncidentService.Status status,
            @RequestParam(required=false) IncidentService.Severity severity,
            @RequestParam(required=false) UUID systemId,
            @RequestParam(defaultValue="") @Size(max=160) String q,
            @RequestParam(defaultValue="false") boolean active,
            @RequestParam(defaultValue="STATUS") IncidentService.Order order,
            @RequestParam(defaultValue="0") @Min(0) int page,
            @RequestParam(defaultValue="50") @Min(1) @Max(100) int size,
            Authentication auth, HttpServletRequest request) {
        return incidents.list(tenant(slug, auth, request, MembershipRole.VIEWER),
                status, severity, systemId, q, active, order, page, size);
    }
    @GetMapping("/servers/{server}/active-incidents")
    IncidentService.IncidentPage activeOnServer(@PathVariable String slug, @PathVariable UUID server,
            @RequestParam(defaultValue="0") @Min(0) int page, @RequestParam(defaultValue="10") @Min(1) @Max(100) int size,
            Authentication auth, HttpServletRequest request) {
        return incidents.activeOnServer(tenant(slug,auth,request,MembershipRole.VIEWER), server, page, size);
    }
    @GetMapping("/incidents/{id}") IncidentService.Detail incident(@PathVariable String slug,@PathVariable UUID id,Authentication auth,HttpServletRequest request){return incidents.detail(tenant(slug,auth,request,MembershipRole.VIEWER),id);}
    @PatchMapping("/incidents/{id}/status") IncidentService.Detail incidentStatus(@PathVariable String slug,@PathVariable UUID id,@Valid@RequestBody IncidentStatusRequest body,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.OPERATOR);var value=incidents.changeStatus(org,id,body.status(),body.cause(),user.id());audit.record(user.id(),org,"INCIDENT_STATUS_CHANGED","INCIDENT",id.toString(),request);return value;}
    @GetMapping("/alerts/channels")List<AlertService.ChannelView>channels(@PathVariable String slug,Authentication auth,HttpServletRequest request){return alerts.channels(tenant(slug,auth,request,MembershipRole.VIEWER));}
    @PostMapping("/alerts/channels")@ResponseStatus(HttpStatus.CREATED)AlertService.ChannelView channelCreate(@PathVariable String slug,@Valid@RequestBody ChannelRequest body,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);var value=alerts.createChannel(org,body.input());audit.record(user.id(),org,"ALERT_CHANNEL_CREATED","ALERT_CHANNEL",value.id().toString(),request);return value;}
    @PutMapping("/alerts/channels/{id}")AlertService.ChannelView channelUpdate(@PathVariable String slug,@PathVariable UUID id,@Valid@RequestBody ChannelRequest body,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);var value=alerts.updateChannel(org,id,body.input());audit.record(user.id(),org,"ALERT_CHANNEL_UPDATED","ALERT_CHANNEL",id.toString(),request);return value;}
    @PostMapping("/alerts/channels/{id}/test")@ResponseStatus(HttpStatus.ACCEPTED)AlertService.TestDeliveryResult channelTest(@PathVariable String slug,@PathVariable UUID id,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);var value=alerts.testChannel(org,id);audit.record(user.id(),org,"ALERT_CHANNEL_TEST_QUEUED","ALERT_CHANNEL",id.toString(),request);return value;}
    @PostMapping("/alerts/telegram/chats")TelegramBotClient.Discovery telegramChats(@PathVariable String slug,@Valid@RequestBody TelegramDiscoveryRequest body,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);var value=alerts.discoverTelegramChats(body.token());audit.record(user.id(),org,"TELEGRAM_BOT_VALIDATED","TELEGRAM_BOT",value.botUsername(),request);return value;}
    @DeleteMapping("/alerts/channels/{id}")@ResponseStatus(HttpStatus.NO_CONTENT)void channelDelete(@PathVariable String slug,@PathVariable UUID id,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);alerts.deleteChannel(org,id);audit.record(user.id(),org,"ALERT_CHANNEL_ARCHIVED","ALERT_CHANNEL",id.toString(),request);}
    @GetMapping("/alerts/rules")List<AlertService.RuleView>rules(@PathVariable String slug,Authentication auth,HttpServletRequest request){return alerts.rules(tenant(slug,auth,request,MembershipRole.VIEWER));}
    @PostMapping("/alerts/rules")@ResponseStatus(HttpStatus.CREATED)AlertService.RuleView ruleCreate(@PathVariable String slug,@Valid@RequestBody RuleRequest body,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);var value=alerts.createRule(org,body.input());audit.record(user.id(),org,"ALERT_RULE_CREATED","ALERT_RULE",value.id().toString(),request);return value;}
    @PutMapping("/alerts/rules/{id}")AlertService.RuleView ruleUpdate(@PathVariable String slug,@PathVariable UUID id,@Valid@RequestBody RuleRequest body,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);var value=alerts.updateRule(org,id,body.input());audit.record(user.id(),org,"ALERT_RULE_UPDATED","ALERT_RULE",id.toString(),request);return value;}
    @DeleteMapping("/alerts/rules/{id}")@ResponseStatus(HttpStatus.NO_CONTENT)void ruleDelete(@PathVariable String slug,@PathVariable UUID id,Authentication auth,HttpServletRequest request){AuthenticatedUser user=principal(auth);UUID org=tenant(slug,auth,request,MembershipRole.ADMIN);alerts.deleteRule(org,id);audit.record(user.id(),org,"ALERT_RULE_ARCHIVED","ALERT_RULE",id.toString(),request);}
    @GetMapping("/alerts/maintenance")List<AlertService.MaintenanceView>maintenance(@PathVariable String slug,Authentication auth,HttpServletRequest request){return alerts.maintenance(tenant(slug,auth,request,MembershipRole.VIEWER));}
    @PostMapping("/alerts/maintenance")@ResponseStatus(HttpStatus.CREATED)AlertService.MaintenanceView maintenanceCreate(@PathVariable String slug,@Valid@RequestBody MaintenanceRequest body,Authentication auth,HttpServletRequest request){return alerts.createMaintenance(tenant(slug,auth,request,MembershipRole.ADMIN),body.input());}
    @DeleteMapping("/alerts/maintenance/{id}")@ResponseStatus(HttpStatus.NO_CONTENT)void maintenanceDelete(@PathVariable String slug,@PathVariable UUID id,Authentication auth,HttpServletRequest request){alerts.deleteMaintenance(tenant(slug,auth,request,MembershipRole.ADMIN),id);}
    @GetMapping("/alerts/notifications")
    AlertService.NotificationPage notifications(@PathVariable String slug,
            @RequestParam(defaultValue="0") @Min(0) int page, @RequestParam(defaultValue="50") @Min(1) @Max(100) int size,
            @RequestParam(required=false) AlertService.DeliveryStatus status,
            @RequestParam(required=false) @Size(max=160) String destination,
            @RequestParam(required=false) Instant from, @RequestParam(required=false) Instant to,
            Authentication auth, HttpServletRequest request) {
        return alerts.notifications(tenant(slug,auth,request,MembershipRole.VIEWER), page, size, status, destination, from, to);
    }
    private UUID tenant(String slug,Authentication auth,HttpServletRequest request,MembershipRole role){return access.require(slug,principal(auth),request.getSession(),role).organization().getId();}private AuthenticatedUser principal(Authentication auth){if(auth==null||!(auth.getPrincipal() instanceof AuthenticatedUser user))throw new ApiException(HttpStatus.UNAUTHORIZED,"authentication_required","Autenticação necessária.");return user;}
    public record IncidentStatusRequest(@NotNull IncidentService.Status status,@Size(max=1000)String cause){}
    public record ChannelRequest(@NotBlank@Size(max=160)String name,@NotNull AlertService.ChannelType type,@NotBlank@Size(max=2000)String destination,@Size(max=2000)String secret,boolean enabled,boolean callMeBotEnabled,@Size(max=40)String callMeBotPhone,@Size(max=200)String callMeBotApiKey){AlertService.ChannelInput input(){return new AlertService.ChannelInput(name,type,destination,secret,enabled,callMeBotEnabled,callMeBotPhone,callMeBotApiKey);}}
    public record TelegramDiscoveryRequest(@NotBlank@Size(max=200)String token){}
    public record RuleRequest(@NotNull UUID channelId,@NotBlank@Size(max=160)String name,@NotNull AlertService.SourceType sourceType,@Min(1)@Max(1000000)int minimumOccurrences,@Min(0)@Max(604800)int cooldownSeconds,boolean notifyRecovery,boolean enabled,Instant muteUntil){AlertService.RuleInput input(){return new AlertService.RuleInput(channelId,name,sourceType,minimumOccurrences,cooldownSeconds,notifyRecovery,enabled,muteUntil);}}
    public record MaintenanceRequest(@NotNull Instant startsAt,@NotNull Instant endsAt,@NotBlank@Size(max=300)String reason){AlertService.MaintenanceInput input(){return new AlertService.MaintenanceInput(startsAt,endsAt,reason);}}
}
