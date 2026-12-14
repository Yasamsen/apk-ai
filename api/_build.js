// Memilih workflow GitHub & nama artifact untuk build APK.
// Bawaan: APK cangkang server (build-apk-server.yml). Isi BUILD_MODE=legacy di Vercel untuk kembali ke APK lama (build-apk.yml).
export function buildTarget() {
  const legacy = String(process.env.BUILD_MODE || '').trim().toLowerCase() === 'legacy';
  return legacy
    ? { legacy: true, workflow: 'build-apk.yml', artifact: 'web2apk-debug-apk' }
    : { legacy: false, workflow: 'build-apk-server.yml', artifact: 'yasam-shell-apk' };
}
