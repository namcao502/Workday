/// Process ids of the TCP listeners on `port`, read from `netstat -ano -p TCP` output.
pub fn listener_process_ids(netstat_output: &str, port: u16) -> Vec<u32> {
    let local_addresses = [format!("127.0.0.1:{port}"), format!("0.0.0.0:{port}")];
    let mut process_ids = Vec::new();
    for line in netstat_output.lines() {
        let columns: Vec<&str> = line.split_whitespace().collect();
        if columns.len() < 5 || columns[0] != "TCP" || columns[3] != "LISTENING" {
            continue;
        }
        if !local_addresses.iter().any(|address| address == columns[1]) {
            continue;
        }
        if let Ok(process_id) = columns[4].parse::<u32>() {
            if !process_ids.contains(&process_id) {
                process_ids.push(process_id);
            }
        }
    }
    process_ids
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:4870           0.0.0.0:0              LISTENING       1234
  TCP    127.0.0.1:4870         0.0.0.0:0              LISTENING       5678
  TCP    127.0.0.1:4870         0.0.0.0:0              LISTENING       5678
  TCP    [::]:4870              [::]:0                 LISTENING       9999
  TCP    127.0.0.1:4870         127.0.0.1:50000        ESTABLISHED     4321
  TCP    127.0.0.1:48700        0.0.0.0:0              LISTENING       1111
  TCP    0.0.0.0:5173           0.0.0.0:0              LISTENING       2222
";

    #[test]
    fn listener_process_ids_reads_only_listeners_on_the_port() {
        assert_eq!(listener_process_ids(SAMPLE, 4870), vec![1234, 5678]);
    }
}
