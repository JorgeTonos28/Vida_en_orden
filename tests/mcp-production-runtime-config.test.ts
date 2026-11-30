import assert from "node:assert/strict";
import test from "node:test";
import { productionExecutionConfiguration } from "../lib/mcp/plans/runtime.ts";
import { parseMcpBuildReleaseId } from "../lib/mcp/plans/build-release.ts";
import {
  MCP_BUSINESS_WRITES_ENABLED,
  MCP_PRODUCTION_EXECUTION_ENABLED,
  MCP_PRODUCTION_EXECUTION_RELEASE_ID,
} from "../lib/mcp/future-contracts.ts";

const releaseId = "a".repeat(40);

test("shared production gates default closed and un-stamped builds have no release", () => {
  const config = productionExecutionConfiguration({}, null);
  assert.equal(config.businessWritesEnabled, false);
  assert.equal(config.productionExecutionEnabled, false);
  assert.equal(config.releaseId, null);
  assert.equal(config.buildReleaseId, null);
  assert.equal(config.ready, false);
  assert.equal(MCP_BUSINESS_WRITES_ENABLED, false);
  assert.equal(MCP_PRODUCTION_EXECUTION_ENABLED, false);
  assert.equal(MCP_PRODUCTION_EXECUTION_RELEASE_ID, null);
});

test("production opens only when both private gates and the configured release match the stamped build", () => {
  const config = productionExecutionConfiguration({
    MCP_BUSINESS_WRITES_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_RELEASE_ID: releaseId,
  }, releaseId);
  assert.equal(config.releaseMatches, true);
  assert.equal(config.ready, true);
});

test("a partial gate, malformed release, or release/build mismatch stays closed", () => {
  const enabled = {
    MCP_BUSINESS_WRITES_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_ENABLED: "true",
    MCP_PRODUCTION_EXECUTION_RELEASE_ID: releaseId,
  };
  assert.equal(productionExecutionConfiguration({ ...enabled, MCP_BUSINESS_WRITES_ENABLED: "false" }, releaseId).ready, false);
  assert.equal(productionExecutionConfiguration({ ...enabled, MCP_PRODUCTION_EXECUTION_ENABLED: "false" }, releaseId).ready, false);
  assert.equal(productionExecutionConfiguration({ ...enabled, MCP_PRODUCTION_EXECUTION_RELEASE_ID: "A".repeat(40) }, releaseId).ready, false);
  assert.equal(productionExecutionConfiguration({ ...enabled, MCP_PRODUCTION_EXECUTION_RELEASE_ID: "a".repeat(39) }, releaseId).ready, false);
  assert.equal(productionExecutionConfiguration(enabled, "b".repeat(40)).ready, false);
  assert.equal(productionExecutionConfiguration(enabled, null).ready, false);
});

test("build release identifiers accept only a lowercase full commit SHA", () => {
  assert.equal(parseMcpBuildReleaseId(releaseId), releaseId);
  assert.equal(parseMcpBuildReleaseId("A".repeat(40)), null);
  assert.equal(parseMcpBuildReleaseId("a".repeat(39)), null);
  assert.equal(parseMcpBuildReleaseId(undefined), null);
});
