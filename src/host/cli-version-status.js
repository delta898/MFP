'use strict';

function parseCliVersion(value) {
    return String(value || '').match(/\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/)?.[1] || '';
}

function compareCliVersions(left, right) {
    const a = left.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
    const b = right.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
    if (!a || !b) return null;
    for (let i = 1; i <= 3; i++) {
        if (+a[i] !== +b[i]) return Math.sign(+a[i] - +b[i]);
    }
    if (a[4] === b[4]) return 0;
    if (!a[4]) return 1;
    if (!b[4]) return -1;
    return Math.sign(a[4].localeCompare(b[4], undefined, { numeric: true }));
}

function createCliVersionStatus({ findExecutable, run, fetchImpl, latestUrl, parseLatest, upgradeCommand, installGuideUrl }) {
    let cached = { at: 0, version: '' };
    let pending = null;
    async function latest() {
        if (cached.at && Date.now() - cached.at < 6 * 60 * 60 * 1000) return cached.version;
        if (pending) return pending;
        pending = (async () => {
            const response = await (fetchImpl || globalThis.fetch)(latestUrl, {
                redirect: 'follow', signal: AbortSignal.timeout(5000)
            });
            if (!response.ok) throw new Error('Version lookup failed.');
            const version = parseCliVersion(await parseLatest(response));
            if (!version) throw new Error('Invalid version.');
            cached = { at: Date.now(), version };
            return version;
        })();
        try { return await pending; } finally { pending = null; }
    }
    return async function getVersionStatus() {
        const executable = findExecutable();
        const [current, latestResult] = await Promise.allSettled([
            executable ? run(['--version'], { timeoutMs: 8000 }) : Promise.resolve(null),
            latest()
        ]);
        const currentVersion = current.status === 'fulfilled' && current.value?.code === 0
            ? parseCliVersion(current.value.stdout) : '';
        const latestVersion = latestResult.status === 'fulfilled' ? latestResult.value : cached.version;
        const comparison = currentVersion && latestResult.status === 'fulfilled' ? compareCliVersions(currentVersion, latestVersion) : null;
        const versionStatus = !executable ? 'not_installed' : comparison === null ? 'check_unavailable'
            : comparison < 0 ? 'update_available' : comparison > 0 ? 'ahead_of_latest' : 'up_to_date';
        return { versionStatus, currentVersion, latestVersion, installGuideUrl,
            upgradeCommand: executable && versionStatus !== 'up_to_date' ? upgradeCommand(executable) : '' };
    };
}

module.exports = { createCliVersionStatus, parseCliVersion, compareCliVersions };
