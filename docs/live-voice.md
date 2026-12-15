# Live voice integrations

Connect a provider under Integrations, then choose the voice provider and live model in the agent’s voice settings. Keep a text provider configured for the agent’s reasoning and delegated work. Active voice sessions use their original configuration until a new session starts.

The JSON tools issue individual HTTP requests. Core holds the streaming audio connection. The five standalone providers use the `realtime` runtime role so they can be selected independently of the default text provider.

## Standalone providers

| Integration | Connection fields | Streaming behavior |
| --- | --- | --- |
| [LiveKit Cloud](https://docs.livekit.io/agents/models/realtime/gpt-live/) | Project hostname prefix, API key and secret | LiveKit Inference supports `openai/gpt-live-1.1` with Core delegation and `openai/gpt-realtime-2.1` or its mini variant with direct tools. [Room management](https://docs.livekit.io/reference/other/roomservice-api/) uses separate short-lived grants. Selecting inference alone does not attach an agent to a room or phone number. |
| [Phonic](https://docs.phonic.ai/docs/build/with-web-sockets/via-web-sockets) | API key | `phonic-1.1` connects over the STS WebSocket with inline tools. Hosted agent management and [outbound calls](https://docs.phonic.ai/api-reference/conversations/outbound-call) are separate HTTP operations. Use `dry_run: true` to validate a call configuration. |
| [Alibaba Cloud Model Studio](https://www.alibabacloud.com/help/en/model-studio/qwen-audio-live) | API key, workspace ID and endpoint region, such as `ap-southeast-1` | `qwen-audio-3.1-live` selects the service. As in Alibaba’s duplex quickstart, the foreground model is `qwen-audio-4.0-realtime-preview`. Core receives delegated work. |
| [Amazon Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-5-sonic.html) | AWS access key ID, secret, region and session token for temporary credentials | `amazon.nova-2-5-sonic` uses the SDK’s bidirectional stream. Enable model access and grant [`bedrock:InvokeModel`](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_InvokeModelWithBidirectionalStream.html). Model discovery requires separate list or get permissions. |
| [Rime](https://docs.rime.ai/docs/prism/migrate-from-openai) | API key | `prism` streams speech and handles tool calls. The public voice list includes voices for other Rime models. Choose a Prism-compatible voice, such as `aurora`. |

Use mono 24 kHz PCM16 at the Core boundary. Qwen and Prism receive 16 kHz input after conversion. The five standalone adapters use server connections. The LiveKit adapter targets LiveKit Cloud.

## Existing integrations

- [OpenAI](https://developers.openai.com/api/docs/guides/live-conversations) adds `gpt-live-1.1` alongside GPT-Live 1 and GPT Realtime 2.1.
- [Gemini](https://ai.google.dev/gemini-api/docs/live-api/thinking) adds `gemini-4-live`. Default or minimal reasoning uses fast mode. Higher reasoning levels require non-blocking tools.
- [xAI](https://docs.x.ai/developers/models/speech-to-speech) adds `grok-voice-3.0` alongside `grok-voice-latest`.

## Verification and metering

Local tests use synthetic requests, WebSocket peers and a mock Bedrock stream. They do not establish account access, live latency, audio quality or telephone delivery. For a live check, use a test account and a short conversation with one read-only tool. Confirm both directions of audio, interruption behavior and one tool result before enabling external actions.

Treat Core cost counters as estimates. LiveKit, Rime and Bedrock have no price mapping here. A missing estimate can display as zero. Check the provider’s billing records for session, backend model, plan and telephony charges.
