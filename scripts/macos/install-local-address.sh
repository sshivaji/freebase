#!/bin/sh
# Optional shortcut for a Mac already running Apple's Apache on loopback port 80.
# Does not install/start a service, run Freebase as root, or move browser data.
set -eu
if [ "$(/usr/bin/uname -s)" != Darwin ] || [ "$(/usr/bin/id -u)" != 0 ]; then
    echo 'Run on macOS: sudo sh scripts/macos/install-local-address.sh' >&2
    exit 1
fi
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
config=/private/etc/apache2/other/zz-freebase-local.conf
pid=$(/bin/cat /private/var/run/httpd.pid)
case "$pid" in ''|*[!0-9]*) echo 'Apache must already be running.' >&2; exit 1;; esac
/bin/kill -0 "$pid"
/usr/sbin/httpd -t
/usr/sbin/httpd -t -c "Include \"$script_dir/zz-freebase-local.conf\""
if [ -e "$config" ] && ! /usr/bin/cmp -s "$script_dir/zz-freebase-local.conf" "$config"; then
    echo "Refusing to replace an existing, different $config" >&2
    exit 1
fi
mapping=$(/usr/bin/awk '{sub(/#.*/, ""); for(i=2;i<=NF;i++) if($i=="freebase.test") print $1}' /etc/hosts)
if [ -n "$mapping" ] && [ "$mapping" != 127.0.0.1 ]; then
    echo 'freebase.test already has another hosts mapping; no changes made.' >&2
    exit 1
fi
umask 077
backup=$(/usr/bin/mktemp -d /private/var/tmp/freebase-local-backup.XXXXXX)
/bin/cp -p /etc/hosts "$backup/hosts"
if [ -e "$config" ]; then /bin/cp -p "$config" "$backup/site.conf"; fi
rollback() {
    result=$?
    trap - EXIT
    if [ "$result" != 0 ]; then
        /bin/cp -p "$backup/hosts" /etc/hosts
        if [ -e "$backup/site.conf" ]; then
            /bin/cp -p "$backup/site.conf" "$config"
        else
            /bin/rm -f "$config"
        fi
        /usr/sbin/httpd -t && /usr/sbin/httpd -k graceful
        echo "Installation failed; restored configuration. Backup: $backup" >&2
    fi
    exit "$result"
}
trap rollback EXIT
/usr/bin/install -o root -g wheel -m 644 "$script_dir/zz-freebase-local.conf" "$config"
if [ -z "$mapping" ]; then
    printf '\n# Freebase local shortcut\n127.0.0.1\tfreebase.test\n' >> /etc/hosts
fi
/usr/sbin/httpd -t
/usr/sbin/httpd -k graceful
/usr/bin/dscacheutil -flushcache
echo "Installed http://freebase.test — backup: $backup"
