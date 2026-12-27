# External edge contract

Nothing on Front Door is deployed from this repository. The profile is shared with other
companies, so the pipeline identity here holds no right on it and FocusApiary Terraform owns
every object. To change one, open a merge request there.

| Object | Where in `FocusApiary/infrastructure` |
|---|---|
| Origin group `hardmagic-briefs-origins`, origin `hardmagic-brief-function`, rule set `HardMagicSecurityHeaders` with its rule `AddSecurityHeaders`, route `hardmagic-briefs-route` | `terraform/environments/focushive/frontdoor-hardmagic-briefs.tf` |
| Custom domain `briefs-hardmagic-com`, WAF policy and its binding | `terraform/environments/focushive/main.tf` |

## What this package needs from the edge

- `briefs.hardmagic.com` with managed TLS;
- the origin host name and the origin host header both set to the Function's own `azurewebsites.net` name (output `functionOriginHostname` of `main.bicep`). The Function answers to no other host name; it reads the public one from `x-forwarded-host`. If that output ever changes, the Terraform value must change with it;
- only `/api/brief-request`, `/api/contact-request`, `/api/unsubscribe` and `/api/health` routed to this origin, over HTTPS only, without caching;
- the response headers that the deploy smoke test checks, set at the edge by `AddSecurityHeaders`;
- the shared WAF in Prevention mode, with 20 requests per minute per client on each of the two form routes. Every other path, `/api/unsubscribe` included, has the general limit of 100 per minute.

The Function limits request bodies to 24,000 bytes itself.

The origin group still has a health probe on `/api/healthz`. With one origin it adds no failover
and only keeps the Function awake (FocusApiary/infrastructure#635). Removing it is a Terraform
change of its own.

## No way around the edge

Direct origin bypass is denied twice:

1. The Function access restriction allows only the `AzureFrontDoor.Backend` service tag when `x-azure-fdid` equals the supplied Front Door profile GUID. The SCM site has its own address rule, declared in `terraform/environments/function-scm-lock` of the same repository.
2. The application verifies `x-azure-fdid` and the forwarded host before parsing any body. A missing or mismatched value returns `404`.

The Front Door GUID is non-secret, but it must be the exact production profile ID. A placeholder cannot pass deployment validation. After an edge change, verify that the edge returns `200` for health while the default `azurewebsites.net` hostname returns `403` or `404` both with and without forged host headers.
