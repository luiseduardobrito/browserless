# The Chromium image built from this repo with docker/chromium/Dockerfile.
# See STEALTH.md for the full build. linux/amd64 only.
ARG CHROMIUM_IMAGE=browserless-chromium:local

# ============================================================
# Browser stage: download, verify and unpack fingerprint-chromium.
# ============================================================
FROM $CHROMIUM_IMAGE AS browser

ARG BROWSER_URL=https://github.com/adryfish/fingerprint-chromium/releases/download/158.0.8127.107/ungoogled-chromium-158.0.8127.107-1-x86_64_linux.tar.xz
ARG BROWSER_SHA256=c2a1f0aae7e04b66a9e3603275399a15c56fc701658fd9a563e0e075c8050963

USER root

RUN apt-get update && apt-get install -y --no-install-recommends xz-utils

RUN curl -fsSL --retry 3 "$BROWSER_URL" -o /tmp/browser.tar.xz && \
    echo "$BROWSER_SHA256  /tmp/browser.tar.xz" | sha256sum -c - && \
    mkdir -p /opt/stealth && \
    tar -xJf /tmp/browser.tar.xz -C /opt/stealth --strip-components=1 --no-same-owner && \
    rm /opt/stealth/chromedriver && \
    chmod -R a+rX /opt/stealth && \
    test -x /opt/stealth/chrome

# The release archive ships without its license, which must accompany it.
COPY docker/stealth/LICENSE.fingerprint-chromium /opt/stealth/LICENSE

# ============================================================
# Runtime stage: the unchanged Chromium image plus the optional browser.
# ============================================================
FROM $CHROMIUM_IMAGE

COPY --from=browser /opt/stealth /opt/stealth

# Stock Chromium by default. To use fingerprint-chromium instead, run with
# -e STEALTH_CHROMIUM_PATH=/opt/stealth/chrome. See STEALTH.md.
ENV STEALTH_CHROMIUM=true
# Match this to the location of the server's IP address.
ENV TZ=America/Sao_Paulo
