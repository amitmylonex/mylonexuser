# Complete AWS migration plan

Prepared 15 December 2026. This supersedes the proposed Render CORS repair as the deployment objective. Target: AWS-hosted frontend, API, database, identity and file storage. Existing services remain temporary rollback sources until AWS validation is complete.

## Verified inventory

| Part | Current state | AWS destination |
| --- | --- | --- |
| Buyer/supplier frontend | Amplify `mylonexuser.amplify.app`; page routing repaired | Keep Amplify |
| Frontend API setting | Points to `mylonexuser.onrender.com` | Replace with verified AWS HTTPS API URL |
| API server | Render serves current frontend traffic; EC2 API also runs privately | Existing EC2 `mylonex-api` |
| Application database | Source Supabase database remains in use by old hosting; RDS holds a migration snapshot | Existing private RDS PostgreSQL `mylonex-db` |
| Login, signup, sessions, recovery | Supabase SDK in both frontend and backend | Cognito user pool with application account mapping |
| Avatars and RFQ input image access | Supabase Storage APIs | Private S3 buckets, scoped IAM and expiring signed URLs |
| Product images and other stored assets | Must inventory every bucket and URL reference | S3 and, where appropriate, CloudFront |
| Email | Postmark configuration in existing backend | SES after domain verification and sending-access checks |
| DNS | `mylonex.com` nameservers are `ns1.dns-parking.com` and `ns2.dns-parking.com` | Existing DNS can point to AWS; moving DNS to Route 53 is optional |
| Admin portal | Separate-origin handoff exists in this frontend; admin application deployment not inventoried in this workspace | Locate actual admin source and deploy separately on AWS |
| External business APIs | WhatsApp/Meta and OpenAI integrations exist | Retain as application integrations unless explicitly replacing their functionality; hosting on AWS does not make them AWS services |

No Azure deployment was performed in this session. Render is a separate hosting provider, not Azure. No additional Render environment changes will be made as part of this AWS plan.

EC2 recheck: service active, local health `ok`, database readiness `ready`, Nginx inactive, application listening only at `127.0.0.1:4000`. RDS snapshot previously verified as 29 tables / 1,291 rows; freshness is not guaranteed. AWS region is Sydney because of account restrictions.

## Target request flow

```text
Browser --HTTPS--> Amplify frontend
        --HTTPS--> AWS API endpoint --> EC2 API --> private RDS
                                              --> private S3
                                              --> SES
        --HTTPS--> Cognito sign-in
EC2 verifies identity and maps it to the existing application user and role.
```

Buyer, supplier and admin remain application roles. CORS access does not confer a role. Application user IDs and record ownership must survive identity migration.

## Ordered execution and acceptance gates

1. **Establish AWS API HTTPS.** The user wants to defer a custom domain. Inspect CloudFront availability and current account limits for a generated `*.cloudfront.net` HTTPS endpoint. Prefer a private VPC origin to EC2 if supported by this account and region. Check origin/subnet/security-group prerequisites before creation. Do not silently upgrade the account or add paid load balancers/NAT gateways. If unavailable, use `api.mylonex.com` with validated DNS/certificate configuration instead. An HTTP IP-and-port URL cannot be used from the HTTPS frontend. Keep port 4000 internal.
   - Gate: HTTPS health/readiness reachable through AWS; origin reachable only by the intended ingress; no caching of authenticated API responses; required methods, query strings and authorization headers forwarded.
2. **Update and validate the AWS backend.** Deploy the reviewed backend commit, configure exact Amplify buyer/supplier and separate admin origins. Keep RDS TLS verification and dedicated runtime database role. Keep AWS WhatsApp/email workers disabled during overlap. Test allowed and untrusted origins, authentication failures and role isolation.
   - Gate: healthy service after restart; existing source system unchanged; tested rollback command and previous environment available.
3. **Switch a test frontend to the AWS API.** Set `VITE_API_URL` to the AWS HTTPS endpoint, rebuild and verify the resulting browser requests. Supabase auth/storage remain explicitly transitional at this step, so it is not yet a complete AWS migration. Prevent overlapping writes to divergent databases: restrict testing or arrange a controlled write freeze/final sync before general use.
   - Gate: browser network requests use AWS, no CORS/mixed-content failures; buyer/supplier flows tested using designated accounts.
4. **Replace Supabase identity with Cognito.** Implement an identity-provider boundary for login, session restore, signup confirmation, password recovery/change and token validation. Add a unique provider/subject-to-existing-user mapping rather than overwriting existing UUID ownership. Preserve account status and server-controlled BUYER/SUPPLIER/ADMIN authorization. Choose and document a Cognito migration-trigger flow or controlled password reset; never assume database copying transfers passwords. No passwords or tokens in logs.
   - Gate: existing account migration, new signup, confirmation, logout/revocation, recovery, expired tokens and all three roles validated before directing real users to Cognito. Retire the migration dependency only when users have migrated or a reset path is in place.
5. **Move files to S3.** Inventory buckets/object counts, export privately, copy and compare counts/checksums where available. Replace Supabase upload/download/signed-URL calls. Preserve object ownership and application references. Public catalog assets and private user/RFQ files require distinct access rules.
   - Gate: avatars, product images and RFQ extraction work; unauthorized cross-user access denied; no public private-file bucket.
6. **Move email to SES and locate the admin deployment.** Verify DNS/sender records and check SES sandbox/sending access. Deploy the actual admin frontend source on a separate AWS origin; do not fabricate an admin app from a redirect setting.
   - Gate: designated test emails delivered, appropriate callback URLs and separate admin access validated.
7. **Final data sync and cutover.** Take fresh source/target backups, freeze or drain old writes, apply a verified final sync preserving IDs/relationships, verify table counts and critical records, then enable AWS production traffic and workers once. Do not overwrite a target that has new writes without a reconciliation plan.
   - Gate: fresh counts, role journeys, real API actions, file access and notification checks pass. Monitor errors and retain a rollback window. A rollback after AWS writes needs data reconciliation, not just changing the URL.
8. **Retire old hosting.** Remove Render, Vercel and Supabase dependencies only after cutover acceptance and retention requirements are met. Stop/deletion actions require separate review; do not delete the only backup. Document AWS costs, backups, monitoring, deployments and recovery procedures.

## Operational decisions

- Existing RDS/EC2 are reused; avoid creating a second database/server merely to fix CORS.
- An AWS-generated HTTPS hostname can avoid an immediate custom-domain DNS change. CloudFront private ingress still needs account eligibility, network configuration and cost review.
- Backend and database are already functioning privately; HTTPS and frontend endpoint selection are the immediate hosting blockers.
- Identity/storage/email migrations require code and data work. Changing `.env` values alone cannot complete them.
- The previously pushed multi-origin code is compatible with existing settings; it does not itself move traffic or databases to AWS.

References: [CloudFront default HTTPS domain](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-https-viewers-to-cloudfront.html), [private VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html), [Cognito user migration](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-import-using-lambda.html).
