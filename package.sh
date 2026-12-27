#!/bin/sh
# Builds the extension's zip file. Only the files Chrome uses go in.
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' manifest.json)
out="chat-folders-$version.zip"
rm -f "$out"
zip -qr "$out" manifest.json _locales privacy.html gizlilik.html LICENSE NOTICE icons src
echo "$out"
