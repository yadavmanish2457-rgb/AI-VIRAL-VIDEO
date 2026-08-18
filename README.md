# AI Viral Studio Auto

This is the real backend version of the app.

## What it does
1. Searches recent YouTube videos across several niches when YOUTUBE_API_KEY is configured.
2. Scores candidates using recency + view velocity.
3. Uses OpenAI to make a Hindi/Hinglish short-form plan.
4. Generates 4 vertical images with the OpenAI image API.
5. Generates narration with OpenAI Text-to-Speech.
6. Uses FFmpeg to combine images + narration into a vertical video.
7. The web UI previews and downloads the generated video.

## Setup
- Install Node.js 18+ and FFmpeg.
- Run `npm install`.
- Copy `.env.example` to `.env`.
- Add OPENAI_API_KEY.
- Add YOUTUBE_API_KEY for live topic discovery.
- Run `npm start`.
- Open http://localhost:3000

Without YouTube key, the app uses a small fallback list. Without OpenAI key, real script/images/voice generation cannot run.

## Important
API keys belong on the server, never in browser JavaScript.
Instagram/YouTube publishing still requires the platform's OAuth/app setup; this package focuses on the automatic content-production pipeline.


## What was fixed
- Added explicit live-YouTube discovery status in the UI.
- Added view counts to trend cards when available.
- Added configurable trend queries through `TREND_QUERIES`.
- Kept API keys server-side.


## YouTube upload
1. Create OAuth 2.0 Web Application credentials in Google Cloud for YouTube Data API.
2. Set `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REDIRECT_URI` in Railway Variables.
3. Set the redirect URI to `https://YOUR-RAILWAY-DOMAIN/oauth2callback`.
4. Open `/api/youtube/auth`, sign in to the YouTube/Google account, and approve access.
5. Generate a video, then choose its privacy and press **Upload to YouTube**.

Uploads default to **Private** for safety; change to Unlisted/Public only when you intentionally choose it.


## Reference Studio
- Upload a sample video you have the right to use.
- The server extracts a small set of frames with FFmpeg and asks the AI to analyze high-level structure, pacing, visual style and improvement opportunities.
- It creates an original improved plan rather than copying the sample's wording or distinctive expression.
- Wikimedia Commons search is available for reference images; check the displayed source/license before reuse.


## VN-style Editor
After a video is generated, the built-in editor provides a scene timeline with reorder, duplicate, delete, per-scene duration, caption text, and server-side MP4 rendering.
