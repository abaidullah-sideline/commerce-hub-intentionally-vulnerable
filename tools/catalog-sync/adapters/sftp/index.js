import SftpClient from 'ssh2-sftp-client';

export async function fetchManifest({ host, port = 22, username, privateKey, remotePath }) {
  const client = new SftpClient();
  try {
    await client.connect({ host, port, username, privateKey });
    const buffer = await client.get(remotePath);
    return JSON.parse(buffer.toString('utf8'));
  } finally {
    await client.end().catch(() => {});
  }
}
