# AI Viral Studio — all-in-one app

## Environment variables
- OPENAI_API_KEY (required for AI generation)
- YOUTUBE_API_KEY (required for live Viral Radar; otherwise demo fallback topics)
- YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET / YOUTUBE_REDIRECT_URI (required for YouTube publishing)
- TEXT_MODEL, IMAGE_MODEL, TTS_MODEL, VOICE (optional)
- REPLICATE_API_TOKEN (optional; reserved for consent-based lip-sync provider integration)

## Run
npm install
npm start

The app is served from `/` and all major features are inside one mobile-first app shell:
Home, Create (Short/Reference/Research/Long/My Face), Viral Radar, Studio/Editor, Publish.
