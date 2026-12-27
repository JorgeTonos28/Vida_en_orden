/** Fixed statements used only by the WebAuthn R1/R2 renewal flow. */
export const AUTHORIZATION_SQL = {
  challenge: "INSERT INTO mcp_owner_authorization_challenges(challenge,owner_id,installation_id,origin,release_id,catalog_digest,created_at,expires_at,used) VALUES(?,?,?,?,?,?,?,?,0)",
  guard: "INSERT INTO mcp_execution_guards(execution_id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM mcp_owner_authorization_challenges WHERE challenge=? AND owner_id=? AND installation_id=? AND origin=? AND release_id=? AND catalog_digest=? AND used=0 AND created_at<=? AND expires_at>? AND expires_at=created_at+?) THEN 1 ELSE 0 END",
  revokePrevious: "UPDATE mcp_owner_authorizations SET revoked_at=? WHERE owner_id=? AND installation_id=? AND revoked_at IS NULL",
  auditPrevious: "INSERT INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at,metrics) SELECT lower(hex(randomblob(16))),owner_id,authorization_id,1,'temporary_authorization_revoked',?,? FROM mcp_owner_authorizations WHERE owner_id=? AND installation_id=? AND revoked_at=? AND authorization_id<>? AND authorized_at<?",
  grant: "INSERT INTO mcp_owner_authorizations(authorization_id,owner_id,installation_id,origin,release_id,catalog_digest,risk_scope,credential_id,challenge,evidence,authorized_at,expires_at,revoked_at) VALUES(?,?,?,?,?,?,'R1,R2',?,?,?,?,?,NULL)",
  consume: "UPDATE mcp_owner_authorization_challenges SET used=1 WHERE challenge=? AND owner_id=? AND used=0 AND created_at<=? AND expires_at>? AND expires_at=created_at+?",
  auditGrant: "INSERT INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at,metrics) VALUES(?,?,?,1,'temporary_authorization_issued',?,?)",
  clearGuard: "DELETE FROM mcp_execution_guards WHERE execution_id=?",
} as const;
