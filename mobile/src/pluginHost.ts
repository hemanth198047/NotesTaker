/** The page that runs one plugin on the phone (J07). It sits in a hidden WebView whose page policy allows no network, no pictures and no frames,
 *  and the app lets it load nothing else. It can only send requests to the app, which checks each one against the plugin's permissions. */
const HOST_SCRIPT = `
(function(){
  var post = window.ReactNativeWebView.postMessage.bind(window.ReactNativeWebView);
  var cmds = {}; var count = 0; var pending = {}; var n = 0;
  function send(m){ post(JSON.stringify(m)); }
  function rpc(method, args){ return new Promise(function(ok, no){ var id = ++n; pending[id] = {ok: ok, no: no}; send({t:'rpc', id: id, method: method, args: args}); }); }
  var marginalia = Object.freeze({
    command: function(name, fn){ if (typeof name === 'string' && name && typeof fn === 'function' && count < 20) { cmds[String(name).slice(0,60)] = fn; count++; } },
    note: Object.freeze({ get: function(){ return rpc('note.get'); }, insert: function(text){ return rpc('note.insert', {text: text}); }, create: function(title, text){ return rpc('note.create', {title: title, text: text}); } }),
    toast: function(text){ return rpc('toast', {text: text}); }
  });
  window.__recv = async function(m){
    if (!m || typeof m !== 'object') return;
    if (m.t === 'load' && typeof m.code === 'string') {
      try { new Function('marginalia', '"use strict";\\n' + m.code)(marginalia); send({t:'ready', commands: Object.keys(cmds)}); } catch (e) { send({t:'error', message: String((e && e.message) || e).slice(0,300)}); }
    } else if (m.t === 'run' && typeof m.name === 'string') {
      var fn = cmds[m.name]; if (!fn) { send({t:'result', id: m.id, error: 'No such command.'}); return; }
      try { send({t:'result', id: m.id, value: await fn(m.ctx)}); } catch (e) { send({t:'result', id: m.id, error: String((e && e.message) || e).slice(0,300)}); }
    } else if (m.t === 'rpcResult' && typeof m.id === 'number') {
      var p = pending[m.id]; delete pending[m.id]; if (p) { if (m.ok) p.ok(m.value); else p.no(new Error(m.error || 'Not allowed.')); }
    }
  };
  send({t:'hello'});
})();`;
export const PLUGIN_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
export const PLUGIN_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PLUGIN_CSP}"></head><body><script>${HOST_SCRIPT}</script></body></html>`;
/** Native -> page message, as a script to inject. */
const esc = (s: string): string => s.replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
export const toPage = (m: unknown): string => `window.__recv(${esc(JSON.stringify(m))}); true;`;
