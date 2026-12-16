#!/usr/bin/env bash
set -euo pipefail

ARCH_IN="${1:?usage: prepare-node-runtime.sh <x86|arm> [destination]}"
DEST="${2:-fnos/app/server/runtime}"
NODE_VERSION="26.15.0"

case "${ARCH_IN}" in
  x86|x64)
    NODE_ARCH="linux-x64"
    NODE_SHA256="8cca2e7a67e8e7d21ba7929638b18c5ad1c77a3229c1105b687dd1522b7c3fc6"
    LIBATOMIC_URL="https://deb.debian.org/debian/pool/main/g/gcc-12/libatomic1_12.2.0-14+deb12u1_amd64.deb"
    LIBATOMIC_SHA256="fbd4e154a6b444229ea002cc209df099209c0adc09102e5fd21239a3d2b55e2d"
    LIBATOMIC_PATH="usr/lib/x86_64-linux-gnu/libatomic.so.1.2.0"
    ;;
  arm|arm64|aarch64)
    NODE_ARCH="linux-arm64"
    NODE_SHA256="9e5b85bcf94d014fa1790a3215f9d72974ad5832fa9f9b9459fa01d415fd30af"
    LIBATOMIC_URL="https://deb.debian.org/debian/pool/main/g/gcc-12/libatomic1_12.2.0-14+deb12u1_arm64.deb"
    LIBATOMIC_SHA256="1693aa13ce2b30d061a519fc28b77b9bab8c8e45804ced5969d99821e1bc2159"
    LIBATOMIC_PATH="usr/lib/aarch64-linux-gnu/libatomic.so.1.2.0"
    ;;
  *)
    echo "Unsupported architecture: ${ARCH_IN}" >&2
    exit 1
    ;;
esac

STEM="node-v${NODE_VERSION}-${NODE_ARCH}"
URL="https://nodejs.org/dist/v${NODE_VERSION}/${STEM}.tar.xz"
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK}"' EXIT

fetch_file() {
  local url="$1" out="$2"
  if [ -n "${NODE_RUNTIME_TARBALL:-}" ] && [ "${out##*/}" = "${STEM}.tar.xz" ]; then
    cp "${NODE_RUNTIME_TARBALL}" "${out}"
  elif [ -n "${LIBATOMIC_DEB:-}" ] && [ "${out##*/}" = "libatomic1.deb" ]; then
    cp "${LIBATOMIC_DEB}" "${out}"
  else
    curl -fsSL --retry 3 --retry-delay 2 -o "${out}" "${url}"
  fi
}

verify_sha() {
  local expected="$1" file="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    printf '%s  %s\n' "${expected}" "${file}" | sha256sum -c -
  else
    printf '%s  %s\n' "${expected}" "${file}" | shasum -a 256 -c -
  fi
}

fetch_file "${URL}" "${WORK}/${STEM}.tar.xz"
verify_sha "${NODE_SHA256}" "${WORK}/${STEM}.tar.xz"
fetch_file "${LIBATOMIC_URL}" "${WORK}/libatomic1.deb"
verify_sha "${LIBATOMIC_SHA256}" "${WORK}/libatomic1.deb"

mkdir -p "${WORK}/libatomic"
(
  cd "${WORK}/libatomic"
  ar x "${WORK}/libatomic1.deb"
  tar -xf data.tar.*
)

tar -xJf "${WORK}/${STEM}.tar.xz" -C "${WORK}" "${STEM}/bin/node" "${STEM}/LICENSE"
rm -rf "${DEST}"
mkdir -p "${DEST}/bin" "${DEST}/lib"
install -m 755 "${WORK}/${STEM}/bin/node" "${DEST}/bin/node"
install -m 644 "${WORK}/${STEM}/LICENSE" "${DEST}/LICENSE"
install -m 755 "${WORK}/libatomic/${LIBATOMIC_PATH}" "${DEST}/lib/libatomic.so.1"
curl -fsSL --retry 3 -o "${DEST}/LIBATOMIC-LICENSE.txt" \
  "https://metadata.ftp-master.debian.org/changelogs/main/g/gcc-12/gcc-12_12.2.0-14+deb12u1_copyright"
printf 'v%s %s\n' "${NODE_VERSION}" "${NODE_ARCH}" > "${DEST}/VERSION"

if [ "${SKIP_NODE_RUNTIME_EXEC:-0}" != "1" ]; then
  LD_LIBRARY_PATH="${DEST}/lib${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}" "${DEST}/bin/node" --version | grep -Fx "v${NODE_VERSION}"
fi
echo "Node ${NODE_VERSION} runtime ready: ${DEST}"
