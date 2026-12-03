/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as analytics from "../analytics.js";
import type * as environments from "../environments.js";
import type * as http from "../http.js";
import type * as lib_envSecrets from "../lib/envSecrets.js";
import type * as lib_knowledge from "../lib/knowledge.js";
import type * as lib_llmClient from "../lib/llmClient.js";
import type * as lib_pluginCatalog from "../lib/pluginCatalog.js";
import type * as lib_providerConfig from "../lib/providerConfig.js";
import type * as lib_qaValidators from "../lib/qaValidators.js";
import type * as lib_testPlanValidators from "../lib/testPlanValidators.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_webAuth from "../lib/webAuth.js";
import type * as lib_webCaseGenerator from "../lib/webCaseGenerator.js";
import type * as lib_webCrypto from "../lib/webCrypto.js";
import type * as lib_webValidators from "../lib/webValidators.js";
import type * as llm from "../llm.js";
import type * as overview from "../overview.js";
import type * as plugins from "../plugins.js";
import type * as projects from "../projects.js";
import type * as pullRequests from "../pullRequests.js";
import type * as qa from "../qa.js";
import type * as qaExplore from "../qaExplore.js";
import type * as qaPlanning from "../qaPlanning.js";
import type * as qaRunner from "../qaRunner.js";
import type * as runner from "../runner.js";
import type * as seed from "../seed.js";
import type * as settings from "../settings.js";
import type * as testPlans from "../testPlans.js";
import type * as testSuites from "../testSuites.js";
import type * as tools from "../tools.js";
import type * as webGenerate from "../webGenerate.js";
import type * as webReport from "../webReport.js";
import type * as webRuns from "../webRuns.js";
import type * as webTests from "../webTests.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  analytics: typeof analytics;
  environments: typeof environments;
  http: typeof http;
  "lib/envSecrets": typeof lib_envSecrets;
  "lib/knowledge": typeof lib_knowledge;
  "lib/llmClient": typeof lib_llmClient;
  "lib/pluginCatalog": typeof lib_pluginCatalog;
  "lib/providerConfig": typeof lib_providerConfig;
  "lib/qaValidators": typeof lib_qaValidators;
  "lib/testPlanValidators": typeof lib_testPlanValidators;
  "lib/validators": typeof lib_validators;
  "lib/webAuth": typeof lib_webAuth;
  "lib/webCaseGenerator": typeof lib_webCaseGenerator;
  "lib/webCrypto": typeof lib_webCrypto;
  "lib/webValidators": typeof lib_webValidators;
  llm: typeof llm;
  overview: typeof overview;
  plugins: typeof plugins;
  projects: typeof projects;
  pullRequests: typeof pullRequests;
  qa: typeof qa;
  qaExplore: typeof qaExplore;
  qaPlanning: typeof qaPlanning;
  qaRunner: typeof qaRunner;
  runner: typeof runner;
  seed: typeof seed;
  settings: typeof settings;
  testPlans: typeof testPlans;
  testSuites: typeof testSuites;
  tools: typeof tools;
  webGenerate: typeof webGenerate;
  webReport: typeof webReport;
  webRuns: typeof webRuns;
  webTests: typeof webTests;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
