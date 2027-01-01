REVOKE ALL ON DATABASE cvereports FROM PUBLIC;
GRANT CONNECT ON DATABASE cvereports TO cvereports;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO cvereports;
GRANT SELECT ON auth_user, dashboard_org, dashboard_project, dashboard_orgmembership,
    dashboard_projectmembership, dashboard_userprofile, dashboard_apitoken,
    "targetApp_domain", "startScan_subdomain", "cveFeed_cveentry", "cveFeed_cvematch"
    TO cvereports;
GRANT UPDATE (last_used_at) ON dashboard_apitoken TO cvereports;
