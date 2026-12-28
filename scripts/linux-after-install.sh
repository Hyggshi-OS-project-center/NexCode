#!/bin/bash

APP_DIR="/opt/NexCode IDE"
EXECUTABLE="nexcode-ide"

if type update-alternatives >/dev/null 2>&1; then
    if [ -L "/usr/bin/${EXECUTABLE}" ] && [ -e "/usr/bin/${EXECUTABLE}" ] && [ "$(readlink "/usr/bin/${EXECUTABLE}")" != "/etc/alternatives/${EXECUTABLE}" ]; then
        rm -f "/usr/bin/${EXECUTABLE}"
    fi
    update-alternatives --install "/usr/bin/${EXECUTABLE}" "${EXECUTABLE}" "${APP_DIR}/${EXECUTABLE}" 100 || ln -sf "${APP_DIR}/${EXECUTABLE}" "/usr/bin/${EXECUTABLE}"
else
    ln -sf "${APP_DIR}/${EXECUTABLE}" "/usr/bin/${EXECUTABLE}"
fi

# Always configure chrome-sandbox as SUID root:4755.
# On Ubuntu 24.04+, `unshare --user true` succeeds when dpkg runs as root,
# causing electron-builder's default template to wrongly use 0755 even though
# AppArmor blocks unprivileged user namespaces when a normal user launches the app.
if [ -f "${APP_DIR}/chrome-sandbox" ]; then
    chown root:root "${APP_DIR}/chrome-sandbox" || true
    chmod 4755 "${APP_DIR}/chrome-sandbox" || true
fi

if hash update-mime-database >/dev/null 2>&1; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications || true
fi
