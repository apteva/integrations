// ============ App Templates ============

export interface AppTemplate {
  slug: string;
  name: string;
  description: string;
  logo: string | null;
  categories: string[];
  auth: AppAuthConfig;
  base_url: string;
  tools: AppToolTemplate[];
  webhooks?: AppWebhookConfig;
  // Integration kind. Defaults to "rest" when absent (every existing
  // template in the catalog). "remote_mcp" means the vendor hosts an
  // MCP server we proxy to instead of generating a local stdio MCP
  // from the `tools` array — see `mcp` below for the connection
  // details. For remote_mcp apps `tools` MAY be left empty (tools are
  // discovered at connect-time via tools/list against the upstream),
  // but suggested entries can still be declared as documentation.
  kind?: AppKind;
  mcp?: RemoteMcpConfig;
  // Opt-in: declare this app as part of a suite that shares one
  // credential across many sub-apps and (optionally) fans out across
  // projects discovered from an account-wide key. Multiple apps with
  // the same `credential_group.id` share a single encrypted credential
  // stored on a master `connections` row; child rows point at the
  // master via `_master_id` in their JSON blob. Leave unset for
  // standalone apps — existing behavior is unchanged.
  credential_group?: CredentialGroup;
  // Scope variants for the app's credentials. When present, takes
  // precedence over `auth.credential_fields` + `auth.headers` for
  // connection creation. An app may expose both `account` (master key
  // that discovers + fans out to projects) and `project` (single
  // project-bound key) or just one. When absent, `auth` is used
  // unchanged — that's the legacy single-key path.
  scopes?: AppScopes;
  // Optional UI components an integration can render in the chat
  // panel. Mirrors apps' `provides.ui_components` — each entry maps
  // to a built React module under integrations/dist/ui/<slug>/<file>
  // and is advertised to the agent by the channels MCP. Components
  // appear in chat when the agent calls
  // respond(components=[{ app: "<slug>", name: "<component-name>", props:{…}}]).
  ui_components?: UIComponent[];
  /** Optional declarative resource browser for the dashboard. The
   *  explorer never defines new capabilities; it only maps friendly
   *  navigation and actions onto existing tools in `tools[]`. */
  explorer?: IntegrationExplorerConfig;
  /** Cheap probe used by the dashboard "Test" button and the
   *  pre-flight check in POST /connections (non-OAuth). When the
   *  user types in credentials and hits save, the server runs this
   *  endpoint with the same credential resolution + signing that a
   *  real tool call would use; if it returns one of the expected
   *  status codes the connection is saved as active, otherwise the
   *  form surfaces an error and nothing is persisted. The probe
   *  should be read-only and zero-arg.
   *
   *  ExpectStatus defaults to [200] when omitted. BaseURL is
   *  optional and overrides AppTemplate.base_url for this probe
   *  only (handy when an auth-introspection endpoint lives on a
   *  different host than the data-plane). */
  health_check?: AppHealthCheck;
  /** Provider-owned URL properties that must be configured before selected
   * tools can ask the provider to fetch media from Apteva. */
  url_properties?: IntegrationURLProperty[];
  /** Marks this app as an agent-runtime backend — an LLM, embedding, or
   *  TTS provider whose credentials get injected into apteva-core's
   *  environment rather than only being called over HTTP by the server.
   *
   *  Presence of this block is what makes a connection eligible for env
   *  injection. Without it a connection is a plain integration and its
   *  credentials never reach a spawned core. Categories can't serve this
   *  role — 62 catalog apps carry the "ai" tag but only a handful are
   *  runtimes. */
  runtime?: AppRuntimeConfig;
  /** Optional stateful provider simulation for test runtimes. Only fake
   *  connections created by a runtime with `simulate: true` use it; real
   *  connections never do. See AppMockConfig. */
  mock?: AppMockConfig;
}

// ============ Provider simulation (test runtimes) ============

/** A catalog-driven, stateful simulation of a provider. The server runs it
 *  for fake connections in test runtimes: tool calls read and change the
 *  simulation state, and emitted events are signed like the provider's own
 *  webhooks and delivered in-process to the runtime's apps. A tool without an
 *  entry in `tools` fails with `mock_unsupported_tool` instead of returning
 *  a generic stub, so a test cannot pass by accident.
 *
 *  Expressions (`require`, `when`, `{{ }}`): dotted paths (`input.to`,
 *  `call.state`), bracket keys (`input['filter[phone_number]']`), single-quoted
 *  strings, numbers, true/false/null, `!`, `==`, `!=`, `&&`, `||` (returns the
 *  first truthy operand) and the functions len, lower, now, uuid, numeric_id,
 *  token('prefix'), fixture_url('name'), the public URL of a fixture file
 *  the server serves (see MOCK_FIXTURES), and fixture_base64('name'), that
 *  file's bytes base64-encoded (at most 512 KiB of file), for apps that
 *  must not fetch a URL. A template string that is exactly `{{expr}}` keeps the
 *  value's type and is omitted from its object when the value is null;
 *  otherwise `{{ }}` interpolates text. An object with `$use: "<template>"`
 *  starts from that named template and overlays its other keys. */
export interface AppMockConfig {
  version: 1;
  /** How delivered webhooks are signed. The server generates a key pair per
   *  simulated connection and stores the public key in `public_key_field`. */
  signing?: AppMockSigning;
  delivery?: AppMockDelivery;
  /** Webhook body template. Variables: event, event_id, occurred_at
   *  (runtime logical time), payload and attempt. */
  envelope?: unknown;
  /** Named provider-shaped errors. Their body may use `{{detail}}`. */
  errors?: Record<string, AppMockError>;
  /** Named object templates used with `$use`. */
  templates?: Record<string, Record<string, unknown>>;
  /** State collections. Each record is keyed by `key` (default "id"). */
  collections: Record<string, AppMockCollection>;
  /** Simulated tools, keyed by tool name. Each must exist in `tools[]`. */
  tools: Record<string, AppMockOperation>;
  /** Provider-side events a test can cause, such as an incoming call. */
  triggers?: Record<string, AppMockTrigger>;
  /** Media streams: `stream` steps make the server act as the provider's
   *  media peer for records of `collection`. */
  media?: AppMockMedia;
}

/** Fixture files every server serves for simulations. Caller audio fixtures
 *  can play into a media stream (`audio`, `stream: play`); the recordings are
 *  for recording download URLs (`fixture_url`). All are 8 kHz 16-bit WAV;
 *  any can be inlined with `fixture_base64`. */
export const MOCK_FIXTURES = {
  callerAudio: ["caller-speech-8k.wav"],
  recordings: ["call-recording-mono.wav", "call-recording-stereo.wav"],
} as const;

/** Caller audio that sends silence frames only. */
export const MOCK_SILENCE = "silence";

/** A simulated media stream. On `stream: start` the server opens the
 *  WebSocket URL the app gave the provider (only the runtime's own apps are
 *  reachable), speaks the provider's media protocol, plays caller audio and
 *  measures what the app sends back. It writes `state` (connecting,
 *  streaming, stopped, closed, failed, interrupted), timestamps, `error`,
 *  `close_code`, `closed_by` and the counters `sent` and `received` into
 *  the stream's record, and emits the lifecycle events below.
 *
 *  Record fields it reads: codec (PCMU, PCMA or L16; "default" is PCMU),
 *  sample_rate (8000 for G.711; L16 defaults to 16000), bidirectional_codec,
 *  bidirectional_sample_rate (default: the forward codec and rate), track,
 *  caller_audio (fixture or "silence"; default `audio`), autoplay (default
 *  true; false waits for a `stream: play` step), call_control_id and
 *  client_state. */
export interface AppMockMedia {
  /** Media protocol. "telnyx" is Telnyx Media Streaming over WebSocket. */
  protocol: "telnyx";
  /** Collection holding one record per stream, keyed by the stream key. */
  collection: string;
  /** Default caller audio fixture. */
  audio: string;
  /** Webhook events for the stream lifecycle. */
  events?: { started?: string; stopped?: string; failed?: string };
  /** Event target, lane and payload; variable `stream` is the record. */
  to?: string;
  lane?: string;
  payload?: Record<string, unknown>;
}

export interface AppMockSigning {
  algorithm: "ed25519";
  /** Credential field that receives the base64 public key. */
  public_key_field: string;
  signature_header: string;
  timestamp_header: string;
  /** Signed message; `{timestamp}` is Unix seconds, `{body}` the raw body. */
  message: string;
}

export interface AppMockDelivery {
  /** Attempts per event, including the first (default 3, max 5). */
  max_attempts?: number;
  /** Response statuses that are retried (transport errors always are). */
  retry_statuses?: number[];
}

export interface AppMockError {
  status: number;
  body: unknown;
}

export interface AppMockCollection {
  /** Field that identifies a record (default "id"). */
  key?: string;
  /** Generator for a missing key: numeric, uuid, or a token prefix. */
  id?: "numeric" | "uuid" | { token: string };
  /** Fields every new record starts with. */
  defaults?: Record<string, unknown>;
  /** Whether a runtime binding may seed records into this collection. */
  seedable?: boolean;
  /** Whether the app that owns the simulated connection may report into
   *  this collection's records: POST /api/integration-simulation/report
   *  (sdk.IntegrationSimulationReporter) shallow-merges fields into an
   *  existing record's `report` object (at most 32 KiB of JSON per record).
   *  Tests read it through the integration state; steps read it as
   *  `record.report.*`. */
  reportable?: boolean;
}

export interface AppMockOperation {
  steps: AppMockStep[];
}

export interface AppMockTrigger extends AppMockOperation {
  description: string;
  input_schema: Record<string, unknown>;
}

/** One step. Exactly one of the operation keys is set; `when` skips it. */
export interface AppMockStep {
  when?: string;
  /** Assign local variables. */
  let?: Record<string, unknown>;
  /** Fail with `error` unless the expression is truthy. */
  require?: string;
  /** Read one record by key into `as`. */
  lookup?: string;
  /** First record matching `where` into `as`. */
  find?: string;
  /** All records matching `where` into `as`. A null `where` value is ignored. */
  list?: string;
  create?: string;
  update?: string;
  delete?: string;
  /** Queue an event for delivery once the operation succeeds. */
  emit?: string;
  /** Hand provider work the platform does not speak itself (SIP, for
   *  example) to the app that owns the simulated connection, once the
   *  operation succeeds. The value is the kind. The server POSTs an
   *  sdk.IntegrationSimulationEvent {integration, connection_id, kind,
   *  collection, id, payload} to the app's /_apteva/runtime/integration-simulation
   *  route with the app's token, in lane order, retrying transport errors and
   *  5xx answers up to delivery.max_attempts (4xx is final). It appears in the
   *  integration state's deliveries as event `handoff:<kind>`. When it fails
   *  for good, the record at `collection`/`id` gets report.state
   *  "handoff_failed" and report.error. The app reports progress into that
   *  record (see AppMockCollection.reportable). */
  handoff?: string;
  /** Collection and key of the record a `handoff` concerns (together, and
   *  the record must exist). The lane defaults to `id`. */
  collection?: string;
  id?: string;
  /** Return the cached response for a repeated key (provider command ids). */
  dedupe?: string;
  /** Media stream action on the record at `key` of media.collection, applied
   *  once the operation succeeds: start (connect to `to`), play (queue caller
   *  `audio`, default the stream's caller audio) or stop. */
  stream?: "start" | "play" | "stop";
  /** Caller audio fixture for `stream: play`. */
  audio?: string;
  /** Return this response. Only the last step must be an unconditional
   *  respond; an earlier one with `when` ends the operation early. Either way
   *  the operation's state changes and events are committed. */
  respond?: unknown;
  key?: string;
  where?: Record<string, unknown>;
  record?: Record<string, unknown>;
  set?: Record<string, unknown>;
  /** Expression for an object merged into the record (after `record`/before `set`). */
  merge?: string;
  omit?: string[];
  unset?: string[];
  as?: string;
  /** Webhook URL for `emit`; WebSocket URL for `stream: start`. */
  to?: string;
  /** Body of an `emit` event or of a `handoff`. */
  payload?: Record<string, unknown>;
  /** Events and hand-offs with the same lane are delivered one at a time,
   *  in order. */
  lane?: string;
  status?: number;
  /** Error name from `errors`, used by require and by a missing record. */
  error?: string;
  detail?: string;
}

/** Compatibility rules belong to the integration; the server enforces them.
 *  Patterns are anchored Go/JS-compatible regular expressions over model IDs.
 *  Only admitted families are verified for the declared purpose (including
 *  text output and tool calling for agent reasoning). Media input is allowed. */
export interface RuntimeModelPolicy {
  purpose: "agent";
  required_methods: string[];
  allowed_id_patterns: string[];
  /** Ordered preferences among eligible, live models; newest numeric version
   *  wins within a preference. Unmatched eligible models are the fallback. */
  tier_preferences: Record<"large" | "medium" | "small", string[]>;
}

export interface AppRuntimeConfig {
  service_tiers?: string[];
  /** Which runtime pool this app feeds. Text and realtime entries register Core
   *  providers. Other roles only export environment variables. */
  role: "llm" | "embeddings" | "tts" | "realtime";
  /** Concrete provider name apteva-core expects in config.json — e.g.
   *  "anthropic", "openai-codex". Replaces the legacy
   *  `type === "llm" ? name : type` normalization that both the server
   *  and the dashboard used to do independently. */
  provider_key: string;
  /** Env vars to inject into the core process, as
   *  ENV_NAME -> template. Three template sources are available:
   *
   *    {{credentials.X}}  decrypted connection credentials, resolved
   *                       AFTER any OAuth refresh so access tokens are
   *                       live. Dots traverse nested objects.
   *    {{config.X}}       the connection's runtime_config JSON — model
   *                       picks and non-secret knobs like base URLs.
   *    {{connection.X}}   row metadata; `id` and `legacy_provider_id`
   *                       are the ones core cares about.
   *
   *  A template whose value resolves empty is omitted from the env map
   *  entirely rather than injected as an empty string — core treats an
   *  empty key as "configured but broken". */
  env: Record<string, string>;
  /** Optional runtime capabilities. "subscription_usage" means the
   *  provider exposes a quota endpoint the dashboard can poll. */
  capabilities?: string[];
  /** Optional purpose-specific view over the live model catalog. Omit to retain
   *  the provider's existing behavior. Preferences never invent unavailable IDs. */
  model_policy?: RuntimeModelPolicy;
  /** Voice-session choices, separate from generateContent text models. */
  realtime?: {
    provider_key: string;
    default_model: string;
    models: Array<{ id: string; name: string; available: boolean; voices?: string[]; default_voice?: string }>;
    voices: string[];
  };
}

export interface IntegrationURLProperty {
  id: string;
  label: string;
  purpose?: string;
  types: Array<"url_prefix" | "domain">;
  verification_methods: Array<"file">;
  setup_url?: string;
}

export interface ExternalFetchInput {
  /** Dot path in the tool input. A [] suffix applies to every array value. */
  path: string;
  /** ID of the AppTemplate.url_properties entry authorizing this fetch. */
  property: string;
  relay?: "required" | "optional";
  https_required?: boolean;
  redirects_allowed?: boolean;
  ttl_seconds?: number;
  max_bytes?: number;
  mime_types?: string[];
  when?: { path: string; equals: unknown };
}

/** Per-app credential probe used by the dashboard's "Test"
 *  button and the pre-flight check at connection-creation time.
 *
 *  Two forms — pick whichever fits the app:
 *
 *  1. Reference an existing tool by name. The runner looks the
 *     tool up in tools[] and reuses its method/path/query_params.
 *     DRY: a fix to the tool propagates to the probe automatically.
 *     Use this when there's a natural read-only zero-arg tool
 *     (S3 list_buckets, GitHub /user, Slack auth.test).
 *
 *       { "tool": "list_buckets" }
 *
 *     Pass `input` if the tool needs parameters:
 *       { "tool": "me", "input": { "scope": "read" } }
 *
 *  2. Synthetic HTTP request. Use when the probe URL doesn't
 *     correspond to any exposed tool (a dedicated /healthz, a
 *     different host, etc.):
 *
 *       { "method": "GET", "path": "/healthz" }
 *
 *  expect_status defaults to [200]. base_url overrides
 *  AppTemplate.base_url for this probe only. */
export interface AppHealthCheck {
  // Form 1 — reference an existing tool by name.
  tool?: string;
  input?: Record<string, unknown>;

  // Form 2 — synthetic HTTP request.
  method?: "GET" | "HEAD" | "POST";
  path?: string;
  base_url?: string;

  expect_status?: number[];

  /** Treat a 401/403 response as "auth valid, permission denied"
   *  when the body contains any of these substrings. Designed
   *  for S3-compatible APIs where bucket-scoped tokens can't
   *  list buckets at account level — R2 returns
   *  `403 <Code>AccessDenied</Code>` for valid bucket-only
   *  tokens but `403 <Code>InvalidAccessKeyId</Code>` for typo'd
   *  ones; listing "AccessDenied" here passes the former and
   *  fails the latter from the same probe. */
  auth_ok_when_body_contains?: string[];
}

// ============ UI Components (chat-attachment cards) ============

export interface UIComponent {
  /** Stable name used by the agent in respond(components=[…]). */
  name: string;
  /** Built module path under /api/integrations/<slug>/<entry>. */
  entry: string;
  /** Render slots this component opts into. The chat MCP filters
   *  the AVAILABLE COMPONENTS catalog by the chat.message_attachment
   *  slot before showing it to the agent. */
  slots?: string[];
  /** Semantic dashboard widget sizes offered by the host. */
  /** Suggested agent-page presets; presentation only, never authorization. */
  recommended_views?: Array<"personal" | "business" | "developer">;
  supported_sizes?: Array<"half" | "full">;
  default_size?: "half" | "full";
  /** Project-wide or attached-agent contextual availability. */
  visibility?: "attached" | "project";
  /** Dashboard Home scopes supported by this same component. Empty means project-only. */
  dashboard_scopes?: Array<"project" | "global">;
  /** App-bus topics that should refresh this component. */
  refresh_topics?: string[];
  /** JSON-Schema-shaped props contract. Required key list +
   *  property types are surfaced in the agent-facing description. */
  props_schema?: {
    type?: "object";
    required?: string[];
    properties?: Record<string, { type?: string; description?: string }>;
  };
  /** Operator-owned settings stored per dashboard widget instance. */
  settings_schema?: {
    type?: "object";
    properties?: Record<string, {
      type?: string;
      title?: string;
      description?: string;
      default?: unknown;
      enum?: unknown[];
    }>;
  };
  /** Soft preview convention: when the dashboard's app-detail panel
   *  mounts this component for visual preview, it spreads these
   *  props. The component decides what synthetic state to render —
   *  typically a `preview: true` boolean flag. */
  preview_props?: Record<string, unknown>;
}

// ============ Integration Explorer (dashboard resource browser) ============

export interface IntegrationExplorerConfig {
  resources: IntegrationExplorerResource[];
}

export interface IntegrationExplorerResource {
  /** Stable resource id, e.g. "collections". */
  id: string;
  /** Human label shown in the explorer navigation. */
  label: string;
  description?: string;
  /** Existing tool name used to list this resource. */
  list_tool: string;
  /** Optional input object sent with list_tool. Values may be templates. */
  list_input?: Record<string, unknown>;
  /** Dot path into the tool response where rows live. Defaults to "Items". */
  response_path?: string;
  /** Dot paths read from each row for compact display. */
  item_id_path?: string;
  item_label_path?: string;
  item_subtitle_path?: string;
  /** Existing tool name used to load details for a selected row. */
  detail_tool?: string;
  /** Input object for detail_tool. Supports {{item.foo}} templates. */
  detail_input?: Record<string, unknown>;
  actions?: IntegrationExplorerAction[];
}

export interface IntegrationExplorerAction {
  label: string;
  tool: string;
  /** Optional preset input. Supports {{item.foo}} templates when an item is selected. */
  input?: Record<string, unknown>;
  destructive?: boolean;
  description?: string;
}

// ============ Remote MCP (vendor-hosted MCP servers) ============

/**
 * "rest" — legacy + default: tools are HTTP endpoints we call directly,
 *           a local stdio MCP is generated per connection from `tools`.
 * "remote_mcp" — vendor hosts an MCP server. After OAuth, we register
 *           the vendor's URL with the instance's MCP gateway and proxy
 *           tool calls through. The agent sees the vendor's tool list
 *           verbatim, no local generation.
 */
export type AppKind = "rest" | "remote_mcp";

export interface RemoteMcpConfig {
  /** Wire format the vendor's MCP server speaks. */
  transport: "http" | "sse";
  /**
   * Fully-qualified URL of the vendor's MCP endpoint. May contain
   * {{credential}} placeholders (e.g. `{{site_url}}/wp-json/...`) for
   * servers whose address differs per connection; the server resolves
   * them when the connection is created and requires the result to be
   * https on a public host.
   */
  url: string;
  /**
   * Header name + template used to authenticate every MCP call to the
   * upstream. Defaults to `Authorization: Bearer {{token}}` when
   * absent. Same {{credential.X}}/{{token}}/{{api_key}} resolution as
   * AppAuthConfig.headers.
   */
  auth_header?: { name: string; value: string };
}

// ============ Credential groups (suites) ============

export interface CredentialGroup {
  /** Stable key used as the master connection's app_slug (prefixed with `_group:`). */
  id: string;
  /** Display name of the suite (e.g. "OmniKit", "SocialCast"). */
  name: string;
  /** Logo for the collapsed suite card in the catalog. */
  logo?: string | null;
  /** Marketing description shown on the connect screen. */
  description?: string;
  /**
   * How to enumerate child projects from an account-wide credential.
   * Called once at connect time and on explicit refresh; never during
   * normal tool execution. All fields inherit from the owning
   * AppTemplate when omitted (base_url, auth.headers).
   */
  discovery?: GroupDiscoveryConfig;
}

export interface GroupDiscoveryConfig {
  list_projects: DiscoveryCall;
}

export interface DiscoveryCall {
  method: "GET" | "POST";
  /** Path relative to base_url (or the owning app's base_url). */
  path: string;
  /** Optional override of the app's base_url. */
  base_url?: string;
  /** Dot/[] path into the JSON response where the project array lives. */
  response_path?: string;
  /** Field on each project object that is its external id. */
  id_field: string;
  /** Field on each project object that is its human label. */
  label_field: string;
}

export interface AppScopes {
  /** Account-wide key that can see multiple projects. */
  account?: AppScope;
  /** Single-project key — legacy-equivalent shape. */
  project?: AppScope;
}

export interface AppScope {
  credential_fields: CredentialField[];
  /** Auth headers for this scope; overrides AppAuthConfig.headers. */
  auth_headers?: Record<string, string>;
  /** Auth query params for this scope; overrides AppAuthConfig.query_params. */
  auth_query?: Record<string, string>;
  /** How a child project_id is injected into each request (account scope only). */
  project_binding?: ProjectBinding;
}

export interface ProjectBinding {
  type: "header" | "path_prefix" | "path_param";
  /** Header name for `header`, path segment template for `path_prefix`, input field name for `path_param`. */
  name: string;
  /** Value template, e.g. "{{project_id}}". Resolved against the child connection metadata. */
  value: string;
}

export interface AppWebhookConfig {
  signature_header: string; // e.g. "x-hub-signature-256", "stripe-signature"
  events: AppWebhookEvent[];
  registration?: WebhookRegistrationConfig; // How to auto-register webhooks with the external service
}

export interface WebhookRegistrationConfig {
  /** HTTP method for registering webhook */
  method: "POST" | "PUT" | "PATCH";
  /** API path for registering webhook (relative to base_url) */
  path: string;
  /** Field name in request body for the callback URL */
  url_field: string;
  /** Field name for events list (if API supports filtering by event) */
  events_field?: string;
  /** Field name for the webhook secret */
  secret_field?: string;
  /** Static fields always included in registration request */
  extra?: Record<string, unknown>;
  /** Content-Type for registration request (default: "application/json") */
  content_type?: string;
  /** Where to find the webhook ID in the response (dot-notation, e.g. "id" or "result.id") */
  id_field?: string;
  /** Where to find a provider-generated signing secret in the create response. */
  response_secret_field?: string;
  /** HTTP method + path to delete a webhook. {id} placeholder for webhook ID */
  delete_path?: string;
  delete_method?: "DELETE" | "POST";
  /** HTTP method + path to list existing webhooks */
  list_path?: string;
  /** Where to find webhook array in list response (dot-notation) */
  list_field?: string;
  /** Notes for services that can't auto-register (UI-only setup) */
  manual_setup?: string;
}

export interface AppWebhookEvent {
  name: string; // e.g. "push", "payment_intent.succeeded"
  description: string;
  /** Omitted or "webhook" means native upstream webhook delivery. "poll" means the server synthesizes events by calling poll.tool. */
  delivery?: "webhook" | "poll";
  poll?: WebhookPollConfig;
}

export interface WebhookPollConfig {
  tool: string;
  default_interval_seconds?: number;
  min_interval_seconds?: number;
  input?: Record<string, unknown>;
  items_path?: string;
  id_fields: string[];
  timestamp_field?: string;
  mode?: "new_items" | "updated_items";
  emit_initial?: boolean;
  max_seen?: number;
}

export interface AppAuthConfig {
  types: AuthType[];
  oauth1?: OAuth1Config;
  oauth2?: OAuthConfig;
  token_exchange?: CredentialTokenExchangeConfig;
  aws_sigv4?: AwsSigv4Config;
  shareasale?: ShareASaleAuthConfig;
  mtls?: MutualTLSConfig;
  signers?: SignerSpec[];
  headers?: Record<string, string>; // e.g. { "Authorization": "Bearer {{token}}" }
  query_params?: Record<string, string>; // e.g. { "api_key": "{{api_key}}" }
  body_params?: Record<string, string>; // e.g. { "key": "{{api_key}}" } for APIs that require auth in JSON body
  credential_fields?: CredentialField[]; // Describes what credentials the user must provide
}

/**
 * Exchanges durable credentials for a short-lived bearer token before an API
 * request. This is for service APIs such as Appcircle whose organization API
 * key cannot authenticate data-plane calls directly.
 */
export interface CredentialTokenExchangeConfig {
  url: string;
  /** Select an exchange URL from a durable credential value. Useful when a
   * provider assigns the token region as part of its credential version. */
  url_selector?: {
    credential_field: string;
    values: Record<string, string>;
  };
  method?: "POST";
  content_type?: "application/x-www-form-urlencoded" | "application/json";
  headers?: Record<string, string>;
  body_params: Record<string, string>;
  access_token_path?: string;
  expires_at_path?: string;
  expires_in_path?: string;
  expiry_skew_seconds?: number;
}

export interface SignerSpec {
  name: string;
  params?: Record<string, unknown>;
}

export interface MutualTLSConfig {
  cert_field?: string;
  key_field?: string;
}

export interface AwsSigv4Config {
  /** AWS service name used in the credential scope (e.g. "ses", "lambda", "dynamodb"). */
  service: string;
}

export interface ShareASaleAuthConfig {
  /** Credential key containing the ShareASale API secret key. */
  secret_field: string;
}

export interface CredentialField {
  name: string; // Internal key stored in credentials.fields
  label: string; // Display label
  description?: string; // Help text
  required?: boolean; // Default true
  default?: string; // Applied when the user leaves an optional field empty
  type?: "password" | "text" | "multiline_password" | "select"; // Default "password"
  /** Closed choices for type=select. */
  options?: string[];
  /** Who supplies the value. OAuth-generated fields are never rendered as
   * operator inputs; user fields remain visible during OAuth setup. */
  source?: "user" | "oauth" | "generated";
  /** Explicit UI suppression for generated/internal credential metadata. */
  hidden?: boolean;
  /** Public fields may be returned to a bound app without exposing the rest of
   * the connection credential bundle. Defaults to secret. */
  exposure?: "secret" | "public";
}

/** "local_cli": the provider runs through a CLI signed in on the server
 *  machine (e.g. the Claude CLI); the connection stores no credentials. */
export type AuthType = "api_key" | "bearer" | "basic" | "oauth1" | "oauth2" | "oauth_device_code" | "local_cli" | "aws_sigv4" | "custom";

export interface OAuth1Config {
  request_token_url: string;
  authorize_url: string;
  access_token_url: string;
  client_id_required: boolean;
  signature_method?: "HMAC-SHA1";
  setup_url?: string;
  setup_steps?: string[];
}

export interface OAuthConfig {
  authorize_url: string;
  token_url: string;
  scopes: string[];
  client_id_required: boolean;
  pkce: boolean;
  client_id_param_name?: string;
  scope_separator?: string;
  token_auth_basic_only?: boolean;
  client_secret_required?: boolean;
  setup_url?: string;        // URL to provider's developer console to create an OAuth app
  setup_steps?: string[];    // Brief setup instructions shown in the UI
  // Extra static query parameters merged into the authorize URL after
  // the standard ones (response_type, client_id, redirect_uri, scope,
  // state, code_challenge*). Required by some providers to actually
  // hand out a refresh_token. Examples:
  //   Google:    { access_type: "offline", prompt: "consent",
  //                include_granted_scopes: "true" }
  //   Microsoft: { prompt: "consent" }
  // Without access_type=offline + prompt=consent on Google, the FIRST
  // authorization yields both access + refresh tokens but every
  // SUBSEQUENT one (after revocation/re-link) yields only an access
  // token — Google only emits the refresh_token on the very first
  // consent and skips the consent screen by default for already-
  // authorized apps.
  extra_authorize_params?: Record<string, string>;
  // ─────────────────────────────────────────────────────────────────
  // The three fields below describe Meta's Instagram/Threads login,
  // which does not fit the RFC 6749 mold. Implemented server-side in
  // oauth_token_calls.go — declaring them in a catalog entry is enough,
  // no per-slug Go. See instagram-api.json.
  //
  // Note the engine refreshes BEFORE expiry (from expires_at, recorded
  // at exchange time), not only on a 401: an expired Instagram token
  // cannot be refreshed at all, so a 401 is already too late.
  // ─────────────────────────────────────────────────────────────────
  /** Dotted path to the token object inside a non-flat token response.
   *  Numeric segments index arrays. Instagram returns
   *  {"data":[{"access_token":…,"user_id":…}]} → "data.0". */
  token_response_path?: string;
  /** A second call made right after the authorization_code grant,
   *  trading the short-lived token for a long-lived one. Instagram's
   *  code grant yields a 1-hour token; ig_exchange_token upgrades it to
   *  60 days. Merged over the first response. */
  long_lived_exchange?: OAuthTokenCall;
  /** Replaces the standard refresh_token grant for providers that renew
   *  using the access token itself and never issue a refresh_token. */
  refresh?: OAuthTokenCall;
  /** Replaces the standard authorization_code form POST. TikTok's
   *  advertiser login takes a JSON body of exactly {app_id, secret,
   *  auth_code}, with no grant_type, redirect_uri or Basic auth. See
   *  tiktok-ads.json. */
  token_request?: OAuthTokenRequest;
  /** Detects a failed token request that arrives as HTTP 2xx, using the
   *  same contract as a tool's response_error. TikTok answers a bad
   *  auth_code with HTTP 200 and a non-zero `code`. */
  token_error?: JsonStatusResponseError;
}

/** A code exchange that isn't the standard form POST. */
export interface OAuthTokenRequest {
  /** Defaults to "form". */
  body_format?: "json" | "form";
  /** The complete request body; nothing standard is added. Values are
   *  templates over {{client_id}}, {{client_secret}}, {{code}},
   *  {{redirect_uri}}, {{code_verifier}} and the connection's
   *  credentials. A template with no value fails the exchange. */
  fields: Record<string, string>;
  /** Also send client_id:client_secret as HTTP Basic auth. */
  basic_auth?: boolean;
}

/** A token call that isn't an RFC 6749 form-POST: different host, a GET,
 *  a vendor grant_type, and the current access token standing in for a
 *  refresh_token. Meta ships this shape twice — Instagram on
 *  graph.instagram.com and Threads on graph.threads.net. */
export interface OAuthTokenCall {
  url: string;
  /** Defaults to GET. */
  method?: "GET" | "POST";
  /** Static query params, typically the vendor grant_type. */
  params?: Record<string, string>;
  /** Whether to send client_secret. Required by Instagram's long-lived
   *  exchange; rejected by its refresh call — hence per-call, not global. */
  send_client_secret?: boolean;
  /** Credential key holding the token to send as access_token.
   *  Defaults to "access_token". Only consulted on the refresh path. */
  credential?: string;
}

export interface AppToolTemplate {
  /** All argument combinations read public data. Only applies to read-only tools. */
  public_read?: boolean;
  name: string;
  description: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
  /** Optional override when one integration mixes hosts. Defaults to AppTemplate.base_url. */
  base_url?: string;
  path: string; // e.g. "/repos/{owner}/{repo}/issues"
  /** Call this tool on a stateless MCP endpoint. Auth body params are injected into its arguments. */
  mcp_tool?: string;
  /** Optional per-tool request headers. Overrides app-level auth headers. */
  headers?: Record<string, string>;
  /** App-level auth headers to suppress for this route. Used for presigned
   * upload URLs where forwarding the provider bearer token would invalidate
   * the signed request. */
  omit_auth_headers?: string[];
  /** Send no request body for a body-bearing method. Some signed APIs (notably
   * S3 CreateBucket) require an exactly empty payload rather than JSON `{}`. */
  body_none?: boolean;
  input_schema: Record<string, unknown>;
  // Canned response returned for this tool when it runs inside a test
  // World (the agent-testing sandbox) and there's no per-eval fixture or
  // recording. Should match the real API's response shape so the agent
  // (and any app parsing it) behaves as it would against production. The
  // curated default; record/replay or a per-eval fixture override it.
  mock_response?: unknown;
  // Names of input fields that should be sent as URL query string
  // parameters instead of being folded into the request body. Required
  // for APIs that mix query+body on POST/PUT/PATCH (e.g. Google Sheets'
  // values:append puts valueInputOption in the URL but the ValueRange in
  // the body). Without this, http-executor sends every non-path field as
  // body content and the API rejects the request.
  query_params?: string[];
  // Map friendly input field names to provider-specific query-string keys.
  // Example: Bunny Stream list_videos exposes collectionId to agents but
  // Bunny's HTTP API expects the query key collection.
  query_param_aliases?: Record<string, string>;
  /** Per input query field: comma-separated values, JSON text (TikTok) or the default repeated keys. */
  query_param_serialization?: Record<string, "csv" | "repeat" | "json">;
  /** Optional per-credential request pacing and bounded retry policy for
   * providers with strict QPS limits. Retries are limited to the declared
   * HTTP statuses or provider-level numeric/string error codes. */
  rate_limit?: ToolRateLimit;
  // Name of an input field containing a provider-returned absolute URL for
  // the next page. The executor only accepts URLs with the same scheme and
  // host as this tool's resolved base URL, then uses the URL verbatim. This
  // is required for APIs such as Reddit Ads whose next_url is opaque.
  continuation_url_param?: string;
  // Map agent-facing input field names to upstream HTTP header names.
  // Declared fields are removed from the normal body/query buckets.
  // Example: Fish Audio maps { model: "model" } because its TTS model
  // selector is a request header rather than a JSON-body field.
  header_params?: Record<string, string>;
  // Build request headers from multiple agent-facing inputs. Transform
  // inputs are local to the runner and are not forwarded in the query/body.
  // byte_range emits e.g. Range: bytes=0-4194303.
  header_transforms?: HeaderTransform[];
  signing?: { signers?: SignerSpec[] };
  response_path?: string; // JSONPath to extract from response
  /** Preserve successful download bytes, including text/JSON, as a binary envelope. */
  response_type?: "binary";
  /** Detect protocol-level failures carried inside a successful HTTP
   * response before response_path extracts the success payload. */
  response_error?: ResponseError;
  // Return the resolved request URL instead of issuing the HTTP call.
  // Useful for deterministic affiliate/link-wrapper URLs where the URL
  // itself is the artifact and fetching it would follow a merchant redirect.
  return_request_url?: boolean;
  // Override the default 30s HTTP timeout for this tool's upstream call.
  // Capped server-side at 600s. Use for tools that legitimately take
  // longer than 30s (image generation, video generation, long-audio
  // transcription, etc).
  timeout_ms?: number;
  /** Maximum caller-selected _apteva.timeout_ms; never above 600000. */
  max_timeout_ms?: number;
  /** A read that needs no credentials on an integration whose other
   *  tools do. Apps may run it by slug without a connection. Integrations
   *  whose auth types include "none" are public as a whole. */
  public?: boolean;
  // Dot-separated paths in the JSON response to strip before the
  // agent sees the payload. Use `[]` to step into every element of
  // an array (e.g. "results.channels[].alternatives[].words"). Runs
  // after response_path so paths are relative to the already-extracted
  // subtree. Unmatched paths are silent no-ops, so minor schema drift
  // won't break the tool. Use this to prune metadata-heavy responses
  // (per-word timestamps, re-serialised transcripts, diagnostic info)
  // that would otherwise blow the agent's context window.
  response_omit?: string[];
  // Name of an input field whose value is raw binary (or a core-rehydrated
  // { _binary, base64, mimeType } envelope). When set AND that input is
  // present, http-executor sends the decoded bytes as the HTTP request
  // body with `Content-Type: application/octet-stream` (overridable via
  // the envelope's mimeType), skipping the normal JSON-body serialization
  // path. Used by endpoints like Deepgram's /v1/listen that accept a raw
  // audio payload on the same URL as their JSON variant.
  body_binary_param?: string;
  // Name of an input field whose value becomes the ENTIRE JSON request
  // body, verbatim, instead of the default "serialize all remaining
  // input fields into a flat JSON object". Use for endpoints whose body
  // is a top-level JSON array (or any non-object JSON value) — e.g. IONOS
  // DNS create-records (POST /zones/{id}/records) takes a bare array of
  // record objects. Path params and tool-declared query_params are still
  // peeled off the URL first; any other remaining inputs are dropped. The
  // request is sent as application/json. Distinct from body_binary_param,
  // which sends raw/binary bytes. Mirrors AppToolDef.BodyRoot on the Go
  // runner in server/integrations.go.
  body_root_param?: string;
  // Multipart/form-data request declaration. file_fields maps input field
  // names to provider form field names, while field_names lists scalar form
  // fields. File values may be base64 strings, data URLs, or raw strings.
  multipart_form?: {
    file_fields?: Record<string, string>;
    field_names?: string[];
    // Text fields whose array values must be emitted as repeated form
    // parts instead of one JSON-encoded string.
    repeat_fields?: string[];
  };
  // Declarative request-body transform applied after URL interpolation and
  // before the generic query/body split. This lets tools expose agent-friendly
  // inputs while sending provider-specific payload shapes such as encoded MIME
  // messages, wrapped JSON, or encoded fields.
  request_transform?: RequestTransform;
  // Declarative response transform applied after response_path and before
  // response_omit. This lets tools return agent-friendly output for provider
  // payloads such as nested email/MIME trees or encoded fields.
  response_transform?: ResponseTransform;
  /** Explicit upstream header names mapped into JSON result fields, including empty 202 bodies. */
  response_header_fields?: Record<string, string>;
  /** Inputs that an external provider fetches itself. The server rewrites
   * eligible signed Storage URLs to a verified, redirect-free relay URL. */
  external_fetch_inputs?: ExternalFetchInput[];
}

export type RequestTransform =
  | MimeEmailRequestTransform
  | Base64FieldRequestTransform
  | JsonWrapRequestTransform
  | JsonApiRequestTransform;

export type ResponseError = GraphQLResponseError | JsonStatusResponseError;

export interface GraphQLResponseError {
  type: "graphql";
  /** Dot paths to GraphQL errors/userErrors arrays. Defaults to ["errors"]. */
  paths?: string[];
}

export interface JsonStatusResponseError {
  type: "json_status";
  /** Dot path containing the provider status code. */
  code_path: string;
  /** Code values considered successful. */
  success_codes: Array<number | string>;
  /** Optional boolean paths where an explicit false means failure. */
  failure_flag_paths?: string[];
  /** Dot path containing a human-readable provider error message. */
  message_path?: string;
}

export interface ToolRateLimit {
  /** Minimum delay between request starts for this app/tool/credential. */
  min_interval_ms: number;
  /** Number of retries after the initial request. Capped by executors. */
  max_retries?: number;
  /** HTTP statuses eligible for retry, for example 429. */
  retry_statuses?: number[];
  /** Values of the top-level provider response `code` eligible for retry. */
  retry_error_codes?: Array<number | string>;
}

export type HeaderTransform = ByteRangeHeaderTransform;

export interface ByteRangeHeaderTransform {
  type: "byte_range";
  /** Upstream header name. Defaults to "Range". */
  header?: string;
  /** Input containing the inclusive first byte. */
  start_param: string;
  /** Input containing the inclusive last byte. Omit for an open-ended range. */
  end_param?: string;
}

export interface MimeEmailRequestTransform {
  type: "mime_email";
  output?: "json";
  /** Dot path where the encoded MIME message should be placed. Defaults to "raw". */
  target?: string;
  /** Defaults to "base64url", matching Gmail's raw message format. */
  encoding?: "base64" | "base64url";
  /** Copy selected original input fields into the transformed JSON body. source -> target dot path. */
  include_fields?: Record<string, string>;
}

export interface Base64FieldRequestTransform {
  type: "base64_field";
  output?: "json";
  source: string;
  target: string;
  encoding?: "base64" | "base64url";
  include_fields?: Record<string, string>;
}

export interface JsonWrapRequestTransform {
  type: "json_wrap";
  output?: "json";
  /** Dot path to place selected fields under. Empty/omitted means top-level. */
  target?: string;
  fields: string[];
  /** Constant fields merged into the selected body before agent inputs. */
  constants?: Record<string, unknown>;
  /** Wrap selected fields in a single-element array, either at target or as the root body. */
  as_array?: boolean;
  include_fields?: Record<string, string>;
}

export interface JsonApiRequestTransform {
  type: "json_api";
  /** JSON:API resource type placed in data.type. */
  resource_type: string;
  /** Optional input field copied to data.id. */
  id_field?: string;
  /** Input fields copied verbatim to data.attributes when present. */
  attributes?: string[];
  /** Friendly input fields converted to JSON:API relationship linkage. */
  relationships?: Record<string, JsonApiRelationship>;
}

export interface JsonApiRelationship {
  source: string;
  resource_type: string;
  /** Build data as an array of linkage objects. The source must be an array of ids. */
  many?: boolean;
}

export type ResponseTransform =
  | EmailMessageResponseTransform
  | EmailThreadResponseTransform
  | Base64FieldDecodeResponseTransform
  | Base64BinaryResponseTransform
  | FieldMapResponseTransform;

export interface Base64BinaryResponseTransform {
  type: "base64_to_binary";
  /** Dot path containing encoded file bytes in a JSON response. */
  source: string;
  encoding?: "base64" | "base64url";
  mime_type?: string;
  /** Optional local input for the file MIME type; never sent upstream. */
  mime_type_param?: string;
}

export interface EmailMessageResponseTransform {
  type: "email_message";
  /** Input field used to select compact/text/html/both/none body output. Kept local and never sent upstream. */
  body_mode_param?: string;
  /** Input field used to cap the total returned body characters. Kept local and never sent upstream. */
  max_chars_param?: string;
  default_body_mode?: "compact" | "text" | "html" | "both" | "none";
  default_max_chars?: number;
  max_chars_limit?: number;
}

export interface EmailThreadResponseTransform {
  type: "email_thread";
}

export interface Base64FieldDecodeResponseTransform {
  type: "base64_field_decode";
  source: string;
  target: string;
  encoding?: "base64" | "base64url";
}

export interface FieldMapResponseTransform {
  type: "field_map";
  fields: Record<string, string>;
}

// ============ Connections ============

export interface Connection {
  id: string;
  app_slug: string;
  app_name: string;
  name: string;
  auth_type: AuthType;
  credentials: ConnectionCredentials;
  status: "active" | "pending" | "expired" | "error";
  project_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConnectionCredentials {
  api_key?: string;
  token?: string;
  bearer_token?: string;
  username?: string;
  password?: string;
  // OAuth2 tokens
  access_token?: string;
  refresh_token?: string;
  token_expires_at?: string;
  // OAuth2 client config (stored per-connection for local OAuth)
  client_id?: string;
  client_secret?: string;
  // Arbitrary fields
  fields?: Record<string, string>;
}

// ============ Local Triggers / Webhooks ============

export interface LocalTriggerConfig {
  id: string;
  slug: string;
  name: string;
  description: string;
  agent_id: string;
  webhook_path: string; // unique path: /api/webhooks/local/:id
  hmac_secret: string | null;
  enabled: boolean;
  project_id: string | null;
  created_at: string;
}

// ============ MCP Server Generation ============

export interface GeneratedMcpServer {
  name: string;
  /** "local" — tools were generated from a REST template. "remote" —
   * vendor hosts the MCP, see `remote` for the upstream URL + headers. */
  type: "local" | "remote";
  source: "local-integration" | "remote-integration";
  /** Generated tools. Always set for "local". For "remote" left empty
   * (the upstream's tools/list is the source of truth). */
  tools: GeneratedMcpTool[];
  /** Present only when `type === "remote"`. */
  remote?: GeneratedRemoteMcp;
}

export interface GeneratedRemoteMcp {
  transport: "http" | "sse";
  url: string;
  /** Resolved auth headers (credentials already substituted). */
  headers: Record<string, string>;
}

export interface GeneratedMcpTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  handler_type: "http";
  http_config: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body_template?: string;
    default_body?: Record<string, string>; // Credential-derived defaults merged into request body
    request_transform?: RequestTransform;
    response_transform?: ResponseTransform;
    response_header_fields?: Record<string, string>;
    response_type?: "binary";
    body_binary_param?: string;
    query_params?: string[];
    query_param_aliases?: Record<string, string>;
    /** Per input query field: comma-separated values, JSON text (TikTok) or the default repeated keys. */
    query_param_serialization?: Record<string, "csv" | "repeat" | "json">;
  };
}

// ============ Storage Interface ============
// Apteva core implements this and passes it to the package

export interface IntegrationsStorage {
  // Connections
  createConnection(conn: Omit<Connection, "id" | "created_at" | "updated_at">): Connection;
  getConnection(id: string): Connection | null;
  listConnections(projectId?: string | null): Connection[];
  updateConnection(id: string, updates: Partial<Connection>): Connection | null;
  deleteConnection(id: string): boolean;

  // Credential encryption (delegated to apteva's crypto)
  encrypt(value: string): string;
  decrypt(value: string): string;
}
