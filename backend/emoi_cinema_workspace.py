"""Serve the pinned upstream cinema UI through Émoi's browser transport."""

import os
from pathlib import Path
import re

from fastapi import HTTPException
from fastapi.responses import Response


PUBLIC_FILES = {
    'index.html', 'app.js', 'styles.css', 'notebook.css', 'ai-activity.css',
    'subtitle-utils.js', 'codex-screening-settings.js', 'notebook.js',
    'notebook-window.js', 'notebook-graph.js', 'skip-settings.js',
    'playback-skip.js', 'playback-sync.js', 'ai-profile-settings.js',
    'ai-connect-settings.js', 'library-shelf.js', 'ai-activity.js',
    'cleanup-dialog.js', 'quick-message-settings.js', 'collection-folder.svg',
    'film-subtitle-settings.js',
}
MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.svg': 'image/svg+xml', '.md': 'text/plain',
}
BRIDGE_SCRIPT = Path(__file__).with_name('cinema-workspace.js')


def runtime_source():
    return Path(os.environ.get('EMOI_CINEMA_SOURCE',
        Path(__file__).with_name('vendor') / 'open_watch_cinema')).resolve()


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise RuntimeError(f'Pinned cinema workspace source changed around {old!r}')
    return source.replace(old, new)


def convert_app(source):
    source = 'const { fetch, EventSource, play, download, image } = window.CinemaWorkspace;\n' + source
    source = replace_once(source, "fetch('/viewing-guide.md')", "fetch('./viewing-guide.md')")
    source = replace_once(source,
                          'loadViewingCadence({ promptInitial: !currentItems.some(item => item.aiPackage?.needsStoryboardUpgrade) })',
                          'loadViewingCadence({ promptInitial: false })')
    source = replace_once(source, 'videoPlayer.src = item.streamUrl;',
                          'play(videoPlayer, item.streamUrl, error => setPlayerNotice(error.message, true));')
    source = replace_once(source, '  videoPlayer.load();\n  playerShell.classList.add',
                          "  playerShell.classList.add")
    source = replace_once(source, '  getRoom: () =>',
                          '  fetchImage: image,\n  getRoom: () =>')
    source = replace_once(source, "  document.querySelector('#exportHtml').href = base + '?format=html';",
                          "  setExportDownload('#exportHtml', base, 'html', notebookOnly);")
    source = replace_once(source, "  document.querySelector('#exportText').href = base + '?format=txt';",
                          "  setExportDownload('#exportText', base, 'txt', notebookOnly);")
    source = replace_once(source, 'function showExportDialog(notebookOnly) {', """
function setExportDownload(selector, base, format, notebookOnly) {
  const link = document.querySelector(selector);
  link.href = '#';
  link.onclick = event => {
    event.preventDefault();
    download(base + '?format=' + format, (notebookOnly ? '观影手记' : '放映记录') + '.' + format)
      .catch(error => setPlayerNotice(error.message, true));
  };
}

function showExportDialog(notebookOnly) {""")
    source = replace_once(source, '        content: cleanContent,',
                          '        content: cleanContent,\n        nonce: crypto.randomUUID(),')
    source = replace_once(source, '      body: JSON.stringify(playback)',
                          '''      body: JSON.stringify({ ...playback, expectedPlayback: {
        lastPositionMs: activeRoom.lastPositionMs,
        playbackState: activeRoom.playbackState,
        seekVersion: activeRoom.seekVersion
      } })''')
    source = replace_once(source, '  onError: (error) => console.error(error)\n});',
                          """  onError: (error) => {
    if (error.code === 'PLAYBACK_VERSION_CONFLICT' && error.current?.id === activeRoom?.id) {
      setPlayerNotice('另一端已更新播放进度。播放器已暂停，请确认后继续。', true);
      videoPlayer.pause();
      activeRoom = selectedRoom = error.current;
    } else console.error(error);
  }
});""")
    return source


def register(app, relay):
    root = runtime_source()

    @app.get('/emoi/cinema/workspace/{asset}')
    async def workspace_asset(asset):
        if asset == 'host.js':
            body = BRIDGE_SCRIPT.read_text(encoding='utf-8')
        elif asset == 'viewing-guide.md':
            path = root / 'docs' / '观影须知' / '观影指南.md'
            if not path.is_file():
                raise HTTPException(404)
            body = path.read_text(encoding='utf-8')
        elif asset in PUBLIC_FILES:
            path = root / 'public' / asset
            if not path.is_file():
                raise HTTPException(503, '完整影院界面需要固定版本的 Open Watch Cinema')
            body = path.read_text(encoding='utf-8')
            if asset == 'index.html':
                body = re.sub(r'(href|src)="/([^"]+)"', r'\1="./\2"', body)
                body = body.replace(" autofocus", "")
                body = replace_once(body, '<script type="module" src="./app.js"></script>',
                                    '<script src="./host.js"></script><script type="module" src="./app.js"></script>')
            elif asset == 'app.js':
                body = convert_app(body)
            elif asset == 'library-shelf.js':
                body = replace_once(body, "icon.src = '/collection-folder.svg';",
                                    "icon.src = './collection-folder.svg';")
        else:
            raise HTTPException(404)
        headers = {'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer'}
        if asset == 'index.html':
            origins = relay.get('ALLOW_ORIGINS') or []
            origins = [origin for origin in origins if re.fullmatch(r'https?://[A-Za-z0-9.:-]+', origin)]
            ancestors = ' '.join(["'self'", *origins])
            headers['content-security-policy'] = (
                "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; "
                "base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors " + ancestors
            )
        return Response(body, media_type=MIME[Path(asset).suffix], headers=headers)
