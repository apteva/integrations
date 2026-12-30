# Music integrations

These tools use the Integrations package directly. Generation and edits can consume provider credits. Keep API keys, OAuth tokens, signed audio parts and temporary media URLs out of logs.

| Catalog entry | Tools | Output |
| --- | --- | --- |
| `elevenlabs` | `create_composition_plan`, `generate_music` | Editable plan or binary audio envelope |
| `mureka` | `generate_lyrics`, `generate_song`, `generate_instrumental`, `get_song_task`, `get_instrumental_task` | Title and lyrics, or an asynchronous job with output choices |
| `gemini` | `generate_music` | Gemini response with audio and edit context |
| `suno` | Discover with MCP `tools/list` after OAuth | Suno controls tools, model choices and result formats |

## Eleven Music

Both calls send `music_v2_5` unless the caller overrides `model_id`. To revise a composition, pass the previous plan to `create_composition_plan` as `source_composition_plan` alongside a new prompt. Pass the entire resulting plan to `generate_music` as `composition_plan`. Keep the model consistent across both calls. For existing v1 section-based plans, specify `music_v1` explicitly. For prompt-only generation, provide `prompt` and optionally `force_instrumental` and `music_length_ms`. Use a plan for seeded generation.

[Composition plans](https://elevenlabs.io/docs/api-reference/music/create-composition-plan) · [Compose](https://elevenlabs.io/docs/api-reference/music/compose)

## Mureka V9.6

Use a Mureka platform API key. For vocals, provide lyrics directly or review the output of `generate_lyrics` first. Submit `lyrics` and optional style `prompt` to `generate_song`. For instrumentals, submit a `prompt` to `generate_instrumental`. Both tools pin `mureka-9.6` and default to one billable track. An explicit `n` can request up to three. Optional `duration` is in seconds, from 120 through 300.

Pass the returned `id` as `task_id` to the corresponding task tool. Poll with backoff while the status is `preparing`, `queued`, `running` or `streaming`. Read `choices` on success. Stop on failure, cancellation or timeout. Repeating the original POST can incur another charge.

[Songs](https://platform.mureka.ai/docs/api/operations/post-v1-song-generate.html) · [Instrumentals](https://platform.mureka.ai/docs/api/operations/post-v1-instrumental-generate.html)

## Google Lyria 4

Use the Gemini paid tier. The tool targets `v1beta/models/lyria-4:generateContent`. Start with a `contents` array containing a user turn with a text part. Describe timing in the prompt. MP3 is the default. To request WAV, set `generationConfig.responseFormat.audio.mimeType` to `AUDIO_WAV`.

Read `candidates[0].content.parts` and find the part containing `inlineData`. The first part may contain text. For an edit, keep the previous user turn and model content, including the audio part and its unchanged `thoughtSignature`, and append a new user turn. Each edit is a separate request.

[Generation and editing](https://ai.google.dev/gemini-api/docs/music-generation?generate-content=true)

## Suno hosted MCP

Suno hosts the connector at `https://api.suno.com/mcp`. Register a public client once with the exact callback URI, authorization code and refresh token grants, code response type and token authentication method `none`. Use the registration endpoint published in the [authorization server metadata](https://studio-api-prod.suno.com/.well-known/oauth-authorization-server/api/v2/external/oauth). Client registration is separate from this package.

For a public MCP client declaring PKCE, the OAuth caller owns each pending authorization. Generate a fresh `codeVerifier` with `randomBytes(32).toString("base64url")` from Node crypto. Store it privately with a separate random, single-use state value in the user's session. Supply both `state` and `codeVerifier` to `startOAuth`. On return, validate and consume the state and supply the same verifier and client ID to `handleOAuthCallback`. Keep the verifier out of redirect URLs and persistent credentials. Refresh the connection as needed before generating its MCP descriptor.

Review the consent screen, particularly the credit spending and library scopes. Use the resulting remote MCP descriptor to discover tools. Check the returned tool schemas for model selection and v6.1 availability before relying on that version.

[Suno setup](https://suno.com/mcp) · [Resource metadata](https://api.suno.com/.well-known/oauth-protected-resource/mcp)

Run `bun test test/music-catalog.test.ts` for local request, response and OAuth checks with synthetic data.
