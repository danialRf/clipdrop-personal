FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3-venv ffmpeg \
 && python3 -m venv /opt/downloader \
 && /opt/downloader/bin/pip install --no-cache-dir 'yt-dlp[default]' \
 && rm -rf /var/lib/apt/lists/*
ENV PATH="/opt/downloader/bin:${PATH}"
WORKDIR /app
COPY index.html server.mjs ./
USER node
EXPOSE 10000
CMD ["node","server.mjs"]
