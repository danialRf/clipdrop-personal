# Clipdrop

[**Open the live app**](https://clipdrop-personal.onrender.com) · [Run locally](#run-locally) · [API](#api)

Clipdrop turns a batch of public video URLs into temporary MP4 or MP3 downloads. Paste up to five YouTube or X links, choose a format and follow each file's progress independently. No account is required.

**Live demo status** — X video and audio downloads were tested on Render. YouTube asked the hosted server for verification during testing, so YouTube downloads can fail there. The free instance may take a minute to wake up.

![Clipdrop showing the URL input, MP4 and MP3 controls and YouTube quality selector](preview.png)

## How it works

The browser submits URLs to a Node.js HTTP server. The server validates each source, rebuilds a canonical URL from the video ID and removes duplicates within a batch. It passes arguments directly to [yt-dlp](https://github.com/yt-dlp/yt-dlp) without a shell. [FFmpeg](https://ffmpeg.org/) merges video and audio tracks or converts the audio to MP3.

A single worker processes the queue to limit memory use on a small instance. The UI polls each job independently, so the first completed file can be downloaded while the rest are processing. Node streams the file from disk to the browser.

| Component | Implementation |
| --- | --- |
| Browser | Responsive HTML, CSS and JavaScript with no build step |
| Server | Node.js built-in modules, in-memory queue and temporary directories |
| Media | yt-dlp, FFmpeg and a choice of YouTube resolution |
| Deployment | Docker and a Render Blueprint |

## Run locally

Install Docker, clone the repository and run the following commands.

```sh
git clone https://github.com/danialRf/clipdrop-personal.git
cd clipdrop-personal
docker build -t clipdrop .
docker run --rm -p 127.0.0.1:10000:10000 clipdrop
```

Open [localhost:10000](http://127.0.0.1:10000). To run without Docker, install Node.js 24, FFmpeg and yt-dlp with its default extras, then run `node server.mjs`. The server binds to all interfaces on `PORT` (default 10000).

Run `node --test smoke.test.mjs` with Node.js 24 to check the HTTP interface. These tests use no external media or credentials.

## API

| Method | Path | Result |
| --- | --- | --- |
| GET | `/health` | Server readiness |
| POST | `/jobs` | Array of job IDs in the `ids` field |
| GET | `/status/{id}` | Progress, metadata or an error |
| GET | `/download/{id}` | Completed file as an attachment |

Example request using a public video you have permission to download. Set `VIDEO_URL` first.

```sh
curl -X POST http://127.0.0.1:10000/jobs \
  -H 'Content-Type: application/json' \
  --data "{\"links\":[\"$VIDEO_URL\"],\"ext\":\"mp4\",\"quality\":\"720\"}"
```

## Operating limits

- Each network address can submit six videos per ten minutes. Each file is limited to 500 MB and four download requests.
- Download URLs contain random IDs. Anyone who has the link can fetch the file until it expires, normally 15 minutes after completion.
- Jobs and files are ephemeral. A restart, redeployment or idle shutdown can end them earlier. Run a single instance because the queue and files are local to the process.
- The [Render configuration](render.yaml) selects the free web service plan. Hosting quotas and source restrictions still apply. Rebuild the Docker image without cache to update yt-dlp.

Use only media you own or have permission to download. The app does not import account cookies.
