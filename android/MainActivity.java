package __PACKAGE__;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Cangkang tipis Yasam AI. Semua tampilan (splash, gerbang key, tombol melayang, panel) dan cara kerja
 * (scan, pilih jawaban, mode otomatis) ada di server: BASE/yasam/shell.html. Aplikasi ini hanya menyediakan:
 *   - WebView situs tujuan (unduhan, upload file, izin kamera/lokasi, halaman offline),
 *   - WebView overlay yang memuat shell.html dari server (ukuran/posisinya diatur oleh shell lewat setMode),
 *   - jembatan generik YasamHost yang jarang berubah (evalPage, capture, setMode, ...).
 * Memperbarui tampilan atau logika cukup dengan deploy server, tanpa build ulang aplikasi.
 */
public class MainActivity extends Activity {
    private static final String START_URL = "__URL__";
    private static final String BASE = "__BASE__";
    private static final String SHELL_URL = BASE + "/yasam/shell.html";
    private static final int FILE_CHOOSER_CODE = 7003;
    private static final int WEB_PERMISSION_CODE = 7001;
    private static final int GEO_PERMISSION_CODE = 7002;

    private FrameLayout root;
    private WebView page;          // situs tujuan
    private WebView ui;            // overlay dari server
    private DragLayout uiHost;     // pembungkus overlay (bisa digeser saat mode "fab")
    private SharedPreferences prefs;
    private volatile boolean uiReady = false;
    private boolean siteStarted = false;
    private String curMode = "full";
    private int dockDp = 520;
    private static final int MIN_DOCK_H_DP = 220, MIN_DOCK_W_DP = 280;
    private int userH = 0, userW = 0;   // ukuran panel pilihan pengguna (dp); 0 = bawaan dari server
    private int dockX = -1, dockY = -1; // posisi panel pilihan pengguna (px); -1 = bawaan (tengah bawah)
    private int moveTopDp = 18, moveBotDp = 62, moveRightDp = 140; // area geser (judul panel); dapat diatur dari server
    private volatile String startScript = "";
    private volatile String finishScript = "";

    private PermissionRequest pendingWebPermission;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private ValueCallback<Uri[]> filePathCallback;

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("yasam_shell", MODE_PRIVATE);
        userH = prefs.getInt("dock_h", 0);
        userW = prefs.getInt("dock_w", 0);
        dockX = prefs.getInt("dock_x", -1);
        dockY = prefs.getInt("dock_y", -1);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#070B16"));
        setContentView(root);
        setupPage();
        setupUi();
    }

    // ===== WebView situs tujuan =====
    private void setupPage() {
        page = new WebView(this);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        page.addJavascriptInterface(new BlobDownloadBridge(), "AndroidBlobDownload");
        page.addJavascriptInterface(new PageBridge(), "AndroidScan");
        page.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                injectScripts(view, false);
                callUi("onPageStarted", JSONObject.quote(url == null ? "" : url));
            }
            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectScripts(view, true);
                callUi("onPageFinished", JSONObject.quote(url == null ? "" : url));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if ("app".equals(request.getUrl().getScheme()) && "retry".equals(request.getUrl().getHost())) {
                    view.loadUrl(START_URL);
                    return true;
                }
                return false;
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) showOfflinePage();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                super.onReceivedHttpError(view, request, response);
                if (request.isForMainFrame() && response.getStatusCode() >= 500) showOfflinePage();
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    Intent intent = params != null ? params.createIntent() : new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    if (intent.getType() == null || intent.getType().equals("*/*")) intent.setType("*/*");
                    startActivityForResult(Intent.createChooser(intent, "Pilih file atau foto"), FILE_CHOOSER_CODE);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
            @Override public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (Build.VERSION.SDK_INT < 23) { request.grant(request.getResources()); return; }
                    java.util.ArrayList<String> needed = new java.util.ArrayList<>();
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) needed.add(Manifest.permission.CAMERA);
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) needed.add(Manifest.permission.RECORD_AUDIO);
                    }
                    if (needed.isEmpty()) request.grant(request.getResources());
                    else { pendingWebPermission = request; requestPermissions(needed.toArray(new String[0]), WEB_PERMISSION_CODE); }
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingWebPermission == request) pendingWebPermission = null;
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (Build.VERSION.SDK_INT < 23 || (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED)) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin; pendingGeoCallback = callback;
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, GEO_PERMISSION_CODE);
                }
            }
        });
        page.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                if (url != null && url.startsWith("blob:")) {
                    String safeName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                    String jsUrl = JSONObject.quote(url);
                    String jsName = JSONObject.quote(safeName);
                    String jsMime = JSONObject.quote(mimeType == null ? "application/octet-stream" : mimeType);
                    String script = "(async function(){try{const r=await fetch(" + jsUrl + ");const b=await r.blob();const reader=new FileReader();reader.onloadend=function(){AndroidBlobDownload.saveBlob(reader.result," + jsName + ",b.type||" + jsMime + ");};reader.readAsDataURL(b);}catch(e){console.error('Blob download failed',e);}})();";
                    page.evaluateJavascript(script, null);
                    return;
                }
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setAllowedOverMetered(true);
                request.setAllowedOverRoaming(true);
                request.setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType));
                request.setDescription("Mengunduh file...");
                request.setMimeType(mimeType != null ? mimeType : "application/octet-stream");
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (manager != null) {
                    manager.enqueue(request);
                    toast("Download dimulai: " + fileName);
                } else {
                    toast("Download tidak tersedia di perangkat ini");
                }
            } catch (Exception e) {
                android.util.Log.e("Yasam", "Download gagal: " + url, e);
                toast("Gagal memulai download: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
            }
        });
        // Tekan lama pada foto: shell di server yang menentukan apa yang ditawarkan.
        page.setOnLongClickListener(v -> {
            WebView.HitTestResult hit = page.getHitTestResult();
            if (hit == null) return false;
            int type = hit.getType();
            if (type == WebView.HitTestResult.IMAGE_TYPE || type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE) {
                String extra = hit.getExtra();
                if (extra != null && !extra.isEmpty()) {
                    callUi("onImageLongPress", JSONObject.quote(extra));
                    return true;
                }
            }
            return false;
        });
        root.addView(page, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    // Skrip dari server: awal halaman (mis. buka blokir salin teks) dan selesai halaman (scan + elemen tambahan).
    private void injectScripts(WebView view, boolean finished) {
        String s = startScript;
        if (view != null && s != null && !s.isEmpty()) view.evaluateJavascript(s, null);
        if (finished) {
            String f = finishScript;
            if (view != null && f != null && !f.isEmpty()) view.evaluateJavascript(f, null);
        }
    }

    private void showOfflinePage() {
        String html = "<!doctype html><html lang='id'><meta name='viewport' content='width=device-width,initial-scale=1'><meta charset='utf-8'><title>Internet tidak tersedia</title><style>body{font-family:system-ui,sans-serif;background:#101827;color:#f3f6ff;display:grid;place-items:center;min-height:90vh;margin:0;padding:24px;text-align:center}main{max-width:360px}h2{font-size:24px}p{color:#c2ccdc;line-height:1.6}</style><main><h2>Internet tidak tersedia</h2><p>Periksa koneksi internet kamu, lalu coba lagi. Jika koneksi sudah aktif, halaman mungkin sedang tidak bisa diakses.</p><a href='app://retry' style='display:inline-block;background:#57d3a5;color:#05281d;text-decoration:none;border-radius:10px;padding:12px 20px;font-weight:700'>Coba lagi</a><p style='font-size:12px;margin-top:28px'>Dev: Yasam &middot; <a href='https://wa.me/6281519986005' style='color:#57d3a5'>WhatsApp 6281519986005</a></p></main></html>";
        page.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    // ===== WebView overlay dari server =====
    private void setupUi() {
        uiHost = new DragLayout(this);
        ui = new WebView(this);
        ui.setBackgroundColor(Color.TRANSPARENT);
        WebSettings s = ui.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        ui.addJavascriptInterface(new Host(), "YasamHost");
        ui.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if ("app".equals(request.getUrl().getScheme()) && "retry".equals(request.getUrl().getHost())) {
                    view.loadUrl(SHELL_URL);
                    return true;
                }
                // Overlay hanya boleh membuka halaman dari server sendiri.
                return !request.getUrl().toString().startsWith(BASE + "/");
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    uiReady = false;
                    applyMode("full", 0, 0);
                    view.loadDataWithBaseURL(null,
                            "<html><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0;background:#0F1226;color:#EAEAFF;font:15px sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px'>Yasam AI butuh internet.<br>Periksa koneksi lalu coba lagi.<br><br><a href='app://retry' style='background:#7C3AED;color:#fff;text-decoration:none;border-radius:10px;padding:12px 20px;font-weight:700'>Coba lagi</a></body></html>",
                            "text/html", "UTF-8", null);
                }
            }
        });
        uiHost.addView(ui, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(uiHost, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // Tinggi panel mengikuti layar & keyboard (adjustResize).
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if ("dock".equals(curMode)) applyDock();
        });
        ui.loadUrl(SHELL_URL);
    }

    // Jendela overlay: "full" (splash/gerbang key), "fab" (tombol melayang, bisa digeser), "dock" (panel di bawah).
    private void applyMode(String mode, int wDp, int hDp) {
        curMode = mode;
        uiHost.setAlpha(1f);
        uiHost.setTranslationX(0f);
        uiHost.setTranslationY(0f);
        if ("fab".equals(mode)) {
            uiHost.dragEnabled = true;
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(wDp > 0 ? wDp : 56), dp(hDp > 0 ? hDp : 56), Gravity.TOP | Gravity.START);
            uiHost.setLayoutParams(lp);
            placeFab();
        } else if ("dock".equals(mode)) {
            uiHost.dragEnabled = false;
            if (hDp > 0) dockDp = hDp;
            applyDock();
        } else {
            uiHost.dragEnabled = false;
            uiHost.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
    }

    // Panel bebas diletakkan di mana saja (seperti bubble): posisi lewat translasi, ukuran lewat layout params.
    private void applyDock() {
        int rootH = root.getHeight(), rootW = root.getWidth();
        if (rootW <= 0 || rootH <= 0) return;
        int h = dp(userH > 0 ? userH : dockDp);
        h = Math.min(h, Math.max(dp(160), rootH - dp(28)));
        int w = userW > 0 ? Math.min(dp(userW), rootW - dp(16)) : rootW - dp(16);
        FrameLayout.LayoutParams cur = uiHost.getLayoutParams() instanceof FrameLayout.LayoutParams ? (FrameLayout.LayoutParams) uiHost.getLayoutParams() : null;
        if (cur == null || cur.width != w || cur.height != h || cur.gravity != (Gravity.TOP | Gravity.START) || cur.leftMargin != 0 || cur.topMargin != 0) {
            uiHost.setLayoutParams(new FrameLayout.LayoutParams(w, h, Gravity.TOP | Gravity.START));
        }
        float x = dockX >= 0 ? dockX : (rootW - w) / 2f;
        float y = dockY >= 0 ? dockY : rootH - h - dp(8);
        uiHost.setX(Math.max(0, Math.min(rootW - w, x)));
        uiHost.setY(Math.max(0, Math.min(rootH - h, y)));
    }

    // Kembalikan ukuran & posisi panel ke bawaan (ketuk dua kali pegangan di tepi atas panel).
    private void resetPanelSize() {
        userH = 0; userW = 0; dockX = -1; dockY = -1;
        prefs.edit().remove("dock_h").remove("dock_w").remove("dock_x").remove("dock_y").apply();
        applyDock();
        toast("Ukuran & posisi panel dikembalikan");
    }

    private void placeFab() {
        root.post(() -> {
            ViewGroup.LayoutParams lp = uiHost.getLayoutParams();
            int w = lp.width, h = lp.height;
            int rw = root.getWidth(), rh = root.getHeight();
            float sx = prefs.getFloat("fab_x", -1f), sy = prefs.getFloat("fab_y", -1f);
            float x = sx >= 0 ? sx : rw - w - dp(8);
            float y = sy >= 0 ? sy : rh * 0.65f;
            uiHost.setX(Math.max(0, Math.min(rw - w, x)));
            uiHost.setY(Math.max(0, Math.min(rh - h, y)));
        });
    }

    // Menyembunyikan tombol melayang jadi titik di tepi layar (true) atau menampilkannya lagi (false).
    private void tuckFab(boolean hidden) {
        if (!"fab".equals(curMode)) return;
        int rw = root.getWidth();
        int w = uiHost.getWidth();
        boolean left = uiHost.getX() + w / 2f < rw / 2f;
        float tx;
        if (hidden) tx = left ? -w * 0.32f : rw - w * 0.68f;
        else tx = left ? dp(8) : rw - w - dp(8);
        uiHost.animate().x(tx).setDuration(220).start();
    }

    // Pembungkus overlay: saat mode "fab", geser jari = memindahkan tombol, ketuk = diteruskan ke halaman overlay.
    private final class DragLayout extends FrameLayout {
        boolean dragEnabled = false;
        private boolean dragging = false;
        private float downX, downY, startX, startY;
        private final int slop;
        private int rzMode = 0;          // 0 tidak ada, 1 ubah tinggi (pegangan atas), 2 ubah lebar (pegangan samping)
        private boolean rzMoved = false;
        private int rzStartH, rzStartW;
        private float rzStartX, rzStartY;
        private long lastTap = 0;

        DragLayout(Context c) {
            super(c);
            slop = ViewConfiguration.get(c).getScaledTouchSlop();
        }

        @Override public boolean onInterceptTouchEvent(MotionEvent e) {
            // Mode panel: pegangan di tepi atas (tinggi) dan tepi kanan tengah (lebar) ditangani langsung di sini.
            if ("dock".equals(curMode)) {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    float x = e.getX(), y = e.getY();
                    if (y < dp(moveTopDp)) rzMode = 1;
                    else if (x > getWidth() - dp(18) && Math.abs(y - getHeight() / 2f) < dp(56)) rzMode = 2;
                    else if (y < dp(moveBotDp) && x < getWidth() - dp(moveRightDp)) rzMode = 3;   // judul panel: geser = pindah
                    else rzMode = 0;
                    if (rzMode != 0) {
                        downX = e.getRawX(); downY = e.getRawY();
                        rzStartH = getHeight(); rzStartW = getWidth();
                        rzStartX = getX(); rzStartY = getY();
                        rzMoved = false;
                        return true;
                    }
                }
                return false;
            }
            if (!dragEnabled) return false;
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downX = e.getRawX(); downY = e.getRawY();
                    startX = getX(); startY = getY();
                    dragging = false;
                    return false;
                case MotionEvent.ACTION_MOVE:
                    if (!dragging && Math.hypot(e.getRawX() - downX, e.getRawY() - downY) > slop) dragging = true;
                    return dragging;
                default:
                    return false;
            }
        }

        // Ubah ukuran panel: geser pegangan atas ke atas/bawah = tinggi; geser pegangan samping = lebar (simetris).
        private void handleResize(MotionEvent e) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_MOVE: {
                    float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                    if (!rzMoved && Math.hypot(dx, dy) > slop) rzMoved = true;
                    if (!rzMoved) return;
                    float d = getResources().getDisplayMetrics().density;
                    int rootH = root.getHeight(), rootW = root.getWidth();
                    if (rzMode == 3) {
                        // Pindah: ikuti jari, tetap di dalam layar.
                        dockX = Math.round(rzStartX + dx);
                        dockY = Math.round(rzStartY + dy);
                    } else if (rzMode == 1) {
                        // Tinggi: tepi bawah tetap, tepi atas mengikuti jari.
                        int h = Math.round((rzStartH - dy) / d);
                        int maxH = Math.round((rootH - dp(28)) / d);
                        userH = Math.max(MIN_DOCK_H_DP, Math.min(maxH, h));
                        int hpx = Math.min(dp(userH), Math.max(dp(160), rootH - dp(28)));
                        dockX = Math.round(rzStartX);
                        dockY = Math.round(rzStartY + rzStartH - hpx);
                    } else {
                        // Lebar: simetris terhadap titik tengah panel.
                        int w = Math.round((rzStartW + 2 * dx) / d);
                        int maxW = Math.round((rootW - dp(16)) / d);
                        userW = Math.max(MIN_DOCK_W_DP, Math.min(maxW, w));
                        if (userW >= maxW - 8) userW = 0;   // hampir penuh = lebar layar penuh
                        int wpx = userW > 0 ? Math.min(dp(userW), rootW - dp(16)) : rootW - dp(16);
                        dockX = Math.round(rzStartX + rzStartW / 2f - wpx / 2f);
                        dockY = Math.round(rzStartY);
                    }
                    applyDock();
                    break;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL: {
                    if (!rzMoved && e.getActionMasked() == MotionEvent.ACTION_UP && rzMode == 1) {
                        long now = System.currentTimeMillis();
                        if (now - lastTap < 350) { resetPanelSize(); lastTap = 0; } else lastTap = now;
                    } else if (rzMoved) {
                        prefs.edit().putInt("dock_h", userH).putInt("dock_w", userW).putInt("dock_x", dockX).putInt("dock_y", dockY).apply();
                    }
                    rzMode = 0; rzMoved = false;
                    break;
                }
                default:
                    break;
            }
        }

        @Override public boolean onTouchEvent(MotionEvent e) {
            if (rzMode != 0) { handleResize(e); return true; }
            if (!dragEnabled || !dragging) return super.onTouchEvent(e);
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_MOVE: {
                    float nx = startX + (e.getRawX() - downX), ny = startY + (e.getRawY() - downY);
                    setX(Math.max(0, Math.min(root.getWidth() - getWidth(), nx)));
                    setY(Math.max(0, Math.min(root.getHeight() - getHeight(), ny)));
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL: {
                    dragging = false;
                    boolean left = getX() + getWidth() / 2f < root.getWidth() / 2f;
                    float target = left ? dp(8) : root.getWidth() - getWidth() - dp(8);
                    animate().x(target).setDuration(180).start();
                    prefs.edit().putFloat("fab_x", target).putFloat("fab_y", getY()).apply();
                    return true;
                }
                default:
                    return true;
            }
        }
    }

    // Kirim panggilan ke shell di server: window.Yasam.fn(args).
    private void callUi(final String fn, final String args) {
        if (ui == null) return;
        final String js = "window.Yasam&&window.Yasam." + fn + "&&window.Yasam." + fn + "(" + args + ")";
        runOnUiThread(() -> ui.evaluateJavascript(js, null));
    }

    // ===== Jembatan generik untuk shell (hanya overlay dari server yang boleh memanggilnya) =====
    private final class Host {
        @JavascriptInterface public String info() {
            try {
                JSONObject o = new JSONObject();
                o.put("v", 1);
                o.put("sdk", Build.VERSION.SDK_INT);
                o.put("density", getResources().getDisplayMetrics().density);
                o.put("site", START_URL);
                o.put("base", BASE);
                return o.toString();
            } catch (Exception e) {
                return "{}";
            }
        }
        @JavascriptInterface public void ready() { uiReady = true; }
        // Atur area geser (judul panel) dari server: batas atas, batas bawah, dan lebar yang dikecualikan di kanan (tombol), dalam dp.
        @JavascriptInterface public void setMoveZone(final int topDp, final int bottomDp, final int rightExcludeDp) {
            moveTopDp = Math.max(4, topDp); moveBotDp = Math.max(moveTopDp + 20, bottomDp); moveRightDp = Math.max(0, rightExcludeDp);
        }
        @JavascriptInterface public void resetPanelSize() { runOnUiThread(() -> MainActivity.this.resetPanelSize()); }
        @JavascriptInterface public void setMode(final String mode, final int wDp, final int hDp) { runOnUiThread(() -> applyMode(mode, wDp, hDp)); }
        @JavascriptInterface public void tuck(final boolean hidden) { runOnUiThread(() -> tuckFab(hidden)); }
        @JavascriptInterface public void setScripts(String start, String finish) {
            startScript = start == null ? "" : start;
            finishScript = finish == null ? "" : finish;
        }
        @JavascriptInterface public void loadSite() {
            runOnUiThread(() -> {
                if (siteStarted) return;
                siteStarted = true;
                page.loadUrl(START_URL);
            });
        }
        @JavascriptInterface public void reloadPage() { runOnUiThread(() -> page.reload()); }
        // Jalankan JavaScript di halaman situs; hasil (JSON) dikirim ke Yasam.onEval(id, hasil).
        @JavascriptInterface public void evalPage(final String id, final String js) {
            runOnUiThread(() -> page.evaluateJavascript(js, value ->
                    callUi("onEval", JSONObject.quote(id) + "," + JSONObject.quote(value == null ? "null" : value))));
        }
        // Potret halaman situs (tanpa overlay); hasil ke Yasam.onCapture / onCaptureError.
        @JavascriptInterface public void capture(final String id) {
            runOnUiThread(() -> {
                final Bitmap shot = captureWebView();
                if (shot == null) { callUi("onCaptureError", JSONObject.quote(id) + "," + JSONObject.quote("Tidak bisa mengambil tampilan layar")); return; }
                new Thread(() -> {
                    String b64 = encodeForAi(shot);
                    if (b64 == null) callUi("onCaptureError", JSONObject.quote(id) + "," + JSONObject.quote("Gagal menyiapkan gambar"));
                    else callUi("onCapture", JSONObject.quote(id) + "," + JSONObject.quote(b64) + "," + JSONObject.quote("image/jpeg"));
                }).start();
            });
        }
        // Unduh gambar situs (membawa cookie halaman); hasil ke Yasam.onFetchImage(id, base64 atau "", mime).
        @JavascriptInterface public void imageB64(final String id, final String url) {
            runOnUiThread(() -> {
                final String cookie = url != null ? CookieManager.getInstance().getCookie(url) : null;
                final String ua = page.getSettings().getUserAgentString();
                final String referer = page.getUrl();
                new Thread(() -> {
                    String b64 = "";
                    try {
                        Bitmap bmp = loadBitmap(url, cookie, ua, referer);
                        String enc = bmp == null ? null : encodeForAi(bmp);
                        if (enc != null) b64 = enc;
                    } catch (Exception e) {
                        android.util.Log.e("Yasam", "Unduh foto gagal", e);
                    }
                    callUi("onFetchImage", JSONObject.quote(id) + "," + JSONObject.quote(b64) + "," + JSONObject.quote("image/jpeg"));
                }).start();
            });
        }
        @JavascriptInterface public void copy(final String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) { toast("Papan klip tidak tersedia"); return; }
                cm.setPrimaryClip(ClipData.newPlainText("Yasam", text == null ? "" : text));
            });
        }
        @JavascriptInterface public void toast(final String message) { runOnUiThread(() -> MainActivity.this.toast(message)); }
        @JavascriptInterface public void openUrl(final String url) {
            runOnUiThread(() -> {
                try {
                    if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) { }
            });
        }
        @JavascriptInterface public void hideKeyboard() {
            runOnUiThread(() -> {
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null && ui != null) imm.hideSoftInputFromWindow(ui.getWindowToken(), 0);
            });
        }
        @JavascriptInterface public void exit() { runOnUiThread(() -> finish()); }
    }

    // Pesan dari halaman situs ke shell (dipanggil skrip scan / blob): AndroidScan.msg(tipe, isi).
    private final class PageBridge {
        @JavascriptInterface public void onContentChanged() { callUi("onPageMsg", JSONObject.quote("changed") + "," + JSONObject.quote("")); }
        @JavascriptInterface public void msg(String type, String payload) {
            callUi("onPageMsg", JSONObject.quote(type == null ? "" : type) + "," + JSONObject.quote(payload == null ? "" : payload));
        }
    }

    private final class BlobDownloadBridge {
        @JavascriptInterface public void saveBlob(String dataUrl, String requestedName, String requestedMime) {
            new Thread(() -> {
                try {
                    String[] parts = dataUrl.split(",", 2);
                    if (parts.length != 2) throw new IOException("Data file tidak valid");
                    byte[] bytes = Base64.decode(parts[1], Base64.DEFAULT);
                    String name = requestedName == null ? "download" : requestedName.replaceAll("[\\/:*?\"<>|]", "_").trim();
                    if (name.isEmpty()) name = "download";
                    final String finalName = name;
                    String mime = requestedMime == null || requestedMime.isEmpty() ? "application/octet-stream" : requestedMime;
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                        values.put(MediaStore.Downloads.MIME_TYPE, mime);
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        values.put(MediaStore.Downloads.IS_PENDING, 1);
                        Uri savedUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (savedUri == null) throw new IOException("Tidak bisa membuat file di folder Download");
                        try (OutputStream out = getContentResolver().openOutputStream(savedUri)) {
                            if (out == null) throw new IOException("Tidak bisa menulis file");
                            out.write(bytes);
                        }
                        ContentValues done = new ContentValues();
                        done.put(MediaStore.Downloads.IS_PENDING, 0);
                        getContentResolver().update(savedUri, done, null, null);
                    } else {
                        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (dir == null) throw new IOException("Folder download tidak tersedia");
                        if (!dir.exists()) dir.mkdirs();
                        try (FileOutputStream out = new FileOutputStream(new File(dir, name))) { out.write(bytes); }
                    }
                    runOnUiThread(() -> toast("Download selesai: " + finalName));
                } catch (Exception e) {
                    android.util.Log.e("Yasam", "Blob download gagal", e);
                    final String reason = e.getMessage() == null ? "gagal menyimpan file" : e.getMessage();
                    runOnUiThread(() -> toast("Download gagal: " + reason));
                }
            }).start();
        }
    }

    // ===== Gambar =====
    private Bitmap captureWebView() {
        try {
            int w = page.getWidth(), h = page.getHeight();
            if (w <= 0 || h <= 0) return null;
            Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            page.draw(new Canvas(bmp));
            return bmp;
        } catch (Throwable t) {
            android.util.Log.e("Yasam", "Tangkap layar gagal", t);
            return null;
        }
    }

    // Ratakan ke latar putih dan atur ukuran (maks 1800 px) lalu JPEG -> base64.
    private String encodeForAi(Bitmap src) {
        try {
            int w = src.getWidth(), h = src.getHeight();
            int longest = Math.max(w, h);
            if (longest <= 0) return null;
            float scale = 1f;
            if (longest > 1800) scale = 1800f / longest;
            else if (longest < 800) scale = Math.min(3f, 800f / longest);
            int nw = Math.max(1, Math.round(w * scale));
            int nh = Math.max(1, Math.round(h * scale));
            Bitmap out = Bitmap.createBitmap(nw, nh, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(out);
            c.drawColor(Color.WHITE);
            c.drawBitmap(src, null, new android.graphics.Rect(0, 0, nw, nh), new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            out.compress(Bitmap.CompressFormat.JPEG, 82, bos);
            return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
        } catch (Throwable t) {
            android.util.Log.e("Yasam", "Siapkan gambar gagal", t);
            return null;
        }
    }

    private Bitmap loadBitmap(String url, String cookie, String ua, String referer) throws Exception {
        byte[] bytes;
        if (url == null) return null;
        if (url.startsWith("data:")) {
            int comma = url.indexOf(',');
            if (comma < 0) return null;
            String meta = url.substring(0, comma);
            String payload = url.substring(comma + 1);
            bytes = meta.contains(";base64") ? Base64.decode(payload, Base64.DEFAULT) : Uri.decode(payload).getBytes("UTF-8");
        } else if (url.startsWith("http://") || url.startsWith("https://")) {
            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            try {
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                if (cookie != null && !cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);
                if (ua != null && !ua.isEmpty()) conn.setRequestProperty("User-Agent", ua);
                if (referer != null && !referer.isEmpty()) conn.setRequestProperty("Referer", referer);
                if (conn.getResponseCode() != 200) return null;
                try (InputStream in = conn.getInputStream()) { bytes = readBytes(in, 25 * 1024 * 1024); }
            } finally {
                conn.disconnect();
            }
        } else {
            return null;
        }
        return decodeBytes(bytes);
    }

    private byte[] readBytes(InputStream in, int cap) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n, total = 0;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > cap) throw new IOException("Foto terlalu besar");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private Bitmap decodeBytes(byte[] bytes) {
        if (bytes == null || bytes.length == 0) return null;
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        int longest = Math.max(bounds.outWidth, bounds.outHeight);
        int sample = 1;
        while (longest / sample > 4000) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    }

    // ===== Siklus aplikasi =====
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_CODE && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    ClipData clip = data.getClipData();
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) results[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == WEB_PERMISSION_CODE && pendingWebPermission != null) {
            boolean allowed = true;
            for (String resource : pendingWebPermission.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) allowed = false;
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) allowed = false;
            }
            if (allowed) pendingWebPermission.grant(pendingWebPermission.getResources()); else pendingWebPermission.deny();
            pendingWebPermission = null;
        } else if (requestCode == GEO_PERMISSION_CODE && pendingGeoCallback != null) {
            boolean allowed = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            pendingGeoCallback.invoke(pendingGeoOrigin, allowed, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    // Tombol kembali: shell yang memutuskan lebih dulu (mis. menutup panel), baru halaman situs mundur atau aplikasi keluar.
    @Override public void onBackPressed() {
        if (ui == null || !uiReady) {
            if (page != null && siteStarted && page.canGoBack()) page.goBack(); else finish();
            return;
        }
        ui.evaluateJavascript("(window.Yasam&&window.Yasam.onBack)?String(!!window.Yasam.onBack()):'false'", v -> {
            if (v != null && v.contains("true")) return;
            if (page != null && siteStarted && page.canGoBack()) page.goBack(); else finish();
        });
    }

    @Override protected void onDestroy() {
        try { if (ui != null) ui.destroy(); } catch (Exception ignored) { }
        try { if (page != null) page.destroy(); } catch (Exception ignored) { }
        super.onDestroy();
    }
}
