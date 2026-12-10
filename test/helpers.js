'use strict';
// Tiny HTTPS client that keeps the login cookie and CSRF token, for tests.
const https = require('https');
function client(port) {
  let cookie = '';
  let csrf = '';
  function req(method, path, body, raw) {
    return new Promise(function (resolve, reject) {
      const data = raw !== undefined ? raw : (body !== undefined ? Buffer.from(JSON.stringify(body)) : null);
      const headers = { 'Content-Type': 'application/json' };
      if (cookie) headers.Cookie = cookie;
      if (csrf) headers['X-CSRF-Token'] = csrf;
      if (data) headers['Content-Length'] = data.length;
      const r = https.request({ host: '127.0.0.1', port: port, path: path, method: method, headers: headers, rejectUnauthorized: false, agent: false }, function (res) {
        const chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () {
          const sc = res.headers['set-cookie'];
          if (sc) cookie = sc[0].split(';')[0];
          const buf = Buffer.concat(chunks);
          let json = null;
          try { json = JSON.parse(buf.toString('utf8')); } catch (e) { /* not json */ }
          if (json && json.me && json.me.csrf) csrf = json.me.csrf;
          if (json && json.csrf) csrf = json.csrf;
          resolve({ status: res.statusCode, json: json, body: buf, headers: res.headers });
        });
      });
      r.on('error', reject);
      if (data) r.write(data);
      r.end();
    });
  }
  return { req: req, get: function (p) { return req('GET', p); }, post: function (p, b) { return req('POST', p, b); },
    put: function (p, b) { return req('PUT', p, b); }, del: function (p) { return req('DELETE', p); },
    setCsrf: function (v) { csrf = v; }, cookie: function () { return cookie; } };
}
module.exports = { client: client, wait: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); } };
