const { readFileSync } = require('node:fs');

exports.picoRssBytes = () => {
  if (process.platform !== 'linux')
    return process.resourceUsage().maxRSS * 1024;

  // getrusage().ru_maxrss can include the forked parent's footprint across exec.
  // VmHWM belongs to the new address space and also captures brief native peaks.
  const status = readFileSync('/proc/self/status', 'utf8');
  const peak = status.match(/^VmHWM:\s+(\d+)\s+kB$/m);
  if (!peak) throw new Error('RSS do worker indisponível');
  return Number(peak[1]) * 1024;
};
