#!/bin/sh
# Eklentinin zip dosyasını hazırlar. Yalnızca Chrome'un kullandığı dosyalar girer.
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' manifest.json)
out="sohbet-klasorleri-$version.zip"
rm -f "$out"
zip -qr "$out" manifest.json gizlilik.html LICENSE icons src
echo "$out"
