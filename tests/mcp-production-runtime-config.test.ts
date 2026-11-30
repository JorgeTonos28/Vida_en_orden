import assert from "node:assert/strict";
import test from "node:test";
import { resolveEffectiveExecutionConfiguration } from "../lib/mcp/plans/execution-config.ts";
import { parseMcpBuildReleaseId } from "../lib/mcp/plans/build-release.ts";
import {
  MCP_BUSINESS_WRITES_ENABLED,
  MCP_PRODUCTION_EXECUTION_ENABLED,
  MCP_PRODUCTION_EXECUTION_RELEASE_ID,
} from "../lib/mcp/future-contracts.ts";

const releaseId = "a".repeat(40);
const contextReleaseId = releaseId;
test("shared production gate defaults and absent configuration remain closed", () => {
  const config = resolveEffectiveExecutionConfiguration({
    environment: {}, contextReleaseId: null, buildReleaseId: null, qaReleaseId: null, credentialCount: 0,
  });
  assert.equal(config.enabled, false);
  assert.equal(config.productionReady, false);
  assert.equal(config.productionConfigured, false);
  assert.equal(MCP_BUSINESS_WRITES_ENABLED, false);
  assert.equal(MCP_PRODUCTION_EXECUTION_ENABLED, false);
  assert.equal(MCP_PRODUCTION_EXECUTION_RELEASE_ID, null);
});

test("production opens only when the two private gates, credential and strict release/build/context all match", () => {
  const config = resolveEffectiveExecutionConfiguration({
    environment: {
      MCP_BUSINESS_WRITES_ENABLED: "true",
      MCP_PRODUCTION_EXECUTION_ENABLED: "true",
      MCP_PRODUCTION_EXECUTION_RELEASE_ID: releaseId,
    },
    contextReleaseId,
    buildReleaseId: releaseId,
    qaReleaseId: null,
    credentialCount: 1,
  });
  assert.equal(config.mode, "production");
  assert.equal(config.releaseMatches, true);
  assert.equal(config.productionReady, true);
  assert.equal(config.enabled, true);
});

test("partial or malformed product settings stay production fail-closed and cannot fall through to QA", () => {
  const environment = {
    MCP_BUSINESS_WRITES_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_ENABLED: "false",
    MCP_QA_EXECUTION_PERMIT: "signed-synthetic-permit",
  };
  const config = resolveEffectiveExecutionConfiguration({
    environment,
    contextReleaseId: releaseId,
    buildReleaseId: releaseId,
    qaReleaseId: releaseId,
    credentialCount: 1,
  });
  assert.equal(config.productionConfigured, true);
  assert.equal(config.mode, "production");
  assert.equal(config.enabled, false);
  assert.equal(resolveEffectiveExecutionConfiguration({
    environment: {
      MCP_BUSINESS_WRITES_ENABLED: "true",
      MCP_PRODUCTION_EXECUTION_ENABLED: "true",
      MCP_PRODUCTION_EXECUTION_RELEASE_ID: "A".repeat(40),
      MCP_QA_EXECUTION_PERMIT: "signed-synthetic-permit",
    },
    contextReleaseId: releaseId,
    buildReleaseId: releaseId,
    qaReleaseId: releaseId,
    credentialCount: 1,
  }).enabled, false);
});

test("each closed production gate, malformed release, mismatch or absent credential stays closed", () => {
  const enabled = {
    MCP_BUSINESS_WRITES_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_RELEASE_ID: releaseId,
  };
  const resolve = (environment: typeof enabled, build = releaseId, context = releaseId, credentials = 1) =>
    resolveEffectiveExecutionConfiguration({ environment, contextReleaseId: context, buildReleaseId: build, qaReleaseId: null, credentialCount: credentials });
  assert.equal(resolve({ ...enabled, MCP_BUSINESS_WRITES_ENABLED: "false" }).enabled, false);
  assert.equal(resolve({ ...enabled, MCP_PRODUCTION_EXECUTION_ENABLED: "false" }).enabled, false);
  assert.equal(resolve({ ...enabled, MCP_PRODUCTION_EXECUTION_RELEASE_ID: "a".repeat(39) }).enabled, false);
  assert.equal(resolve(enabled, "b".repeat(40)).enabled, false);
  assert.equal(resolve(enabled, releaseId, "b".repeat(40)).enabled, false);
  assert.equal(resolve(enabled, releaseId, releaseId, 0).enabled, false);
});

test("synthetic QA requires an exact QA build and signed permit, with no production settings present", () => {
  const config = resolveEffectiveExecutionConfiguration({
    environment: { MCP_QA_EXECUTION_PERMIT: "signed-permit" },
    contextReleaseId: releaseId,
    buildReleaseId: null,
    qaReleaseId: releaseId,
    credentialCount: 1,
  });
  assert.equal(config.mode, "synthetic-qa");
  assert.equal(config.enabled, true);
});

test("build release identifiers accept only a lowercase full commit SHA", () => {
  assert.equal(parseMcpBuildReleaseId(releaseId), releaseId);
  assert.equal(parseMcpBuildReleaseId("A".repeat(40)), null);
  assert.equal(parseMcpBuildReleaseId("a".repeat(39)), null);
  assert.equal(parseMcpBuildReleaseId(undefined), null);
});
