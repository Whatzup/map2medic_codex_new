# Release acceptance checklist

The retired backend source, tests, launchers, workflow and deployment templates were archived outside the application directory. The archive excludes secrets and uploads. For historical comparison verify its checksum and extract into a separate empty directory with no production credentials. Keep database and file backups separate.

1. Run the deployment guide in an isolated environment. Review any changes to scripts/route-baseline.json against the API contract.
2. Compare expected fields, errors and writes for patient, provider and staff roles on staging. Include OTP delivery, family access, private files, payment settlement, dispatch reassignment, socket delivery, consultation and both visit completion orders.
3. Rehearse restoration of the previous release, database and private uploads. Reconcile payment records and verify service ownership.
4. Verify health, readiness and build identity through the public proxy before promotion. Record evidence and keep the manual production gate closed until approved.
