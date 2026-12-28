//! Process memory and CPU sampling, no polling thread required.

#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
pub struct Sample {
    pub rss_kb: u64,
    pub peak_kb: u64,
    pub cpu_ms: u64,
}

#[cfg(target_os = "linux")]
pub fn sample() -> Sample {
    let mut s = Sample::default();
    if let Ok(txt) = std::fs::read_to_string("/proc/self/status") {
        for line in txt.lines() {
            if let Some(v) = line.strip_prefix("VmRSS:") {
                s.rss_kb = first_kb(v);
            } else if let Some(v) = line.strip_prefix("VmHWM:") {
                s.peak_kb = first_kb(v);
            }
        }
    }
    if let Ok(txt) = std::fs::read_to_string("/proc/self/stat") {
        // fields 14,15 are utime, stime in clock ticks (after the comm field).
        if let Some(rest) = txt.rsplit(')').next() {
            let parts: Vec<&str> = rest.split_whitespace().collect();
            if parts.len() > 13 {
                let ut: u64 = parts[11].parse().unwrap_or(0);
                let st: u64 = parts[12].parse().unwrap_or(0);
                s.cpu_ms = (ut + st) * 10; // 100 Hz clock
            }
        }
    }
    s
}

#[cfg(target_os = "linux")]
fn first_kb(v: &str) -> u64 {
    v.split_whitespace().next().and_then(|n| n.parse().ok()).unwrap_or(0)
}

#[cfg(windows)]
pub fn sample() -> Sample {
    use std::mem::{size_of, zeroed};
    use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
    let mut s = Sample::default();
    unsafe {
        let mut c: PROCESS_MEMORY_COUNTERS = zeroed();
        c.cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        if GetProcessMemoryInfo(GetCurrentProcess(), &mut c, c.cb) != 0 {
            s.rss_kb = c.WorkingSetSize as u64 / 1024;
            s.peak_kb = c.PeakWorkingSetSize as u64 / 1024;
        }
        let mut created = zeroed();
        let mut exited = zeroed();
        let mut kernel = zeroed();
        let mut user = zeroed();
        if GetProcessTimes(GetCurrentProcess(), &mut created, &mut exited, &mut kernel, &mut user) != 0 {
            let k = ((kernel.dwHighDateTime as u64) << 32) | kernel.dwLowDateTime as u64;
            let u = ((user.dwHighDateTime as u64) << 32) | user.dwLowDateTime as u64;
            s.cpu_ms = (k + u) / 10_000;
        }
    }
    s
}

/// Free memory in MB, used as a preflight before a model that needs a lot.
#[cfg(target_os = "linux")]
pub fn available_mb() -> u64 {
    if let Ok(txt) = std::fs::read_to_string("/proc/meminfo") {
        for line in txt.lines() {
            if let Some(v) = line.strip_prefix("MemAvailable:") {
                return first_kb(v) / 1024;
            }
        }
    }
    0
}

#[cfg(windows)]
pub fn available_mb() -> u64 {
    use std::mem::zeroed;
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    unsafe {
        let mut m: MEMORYSTATUSEX = zeroed();
        m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut m) != 0 {
            return (m.ullAvailPhys / (1024 * 1024)) as u64;
        }
    }
    0
}
