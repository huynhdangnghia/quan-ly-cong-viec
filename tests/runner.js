// Tiny in-browser test runner. Results go to <pre id="out"> and document.title,
// so tests/run.sh can read them from headless Chrome's --dump-dom output.
(function () {
  'use strict';
  var tests = [];
  var globalErrors = [];

  window.addEventListener('error', function (e) {
    globalErrors.push((e && e.message) || String(e));
  });

  function fmt(v) {
    try { return JSON.stringify(v); } catch (err) { return String(v); }
  }

  function isDeepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(b, ka[i])) return false;
      if (!isDeepEqual(a[ka[i]], b[ka[i]])) return false;
    }
    return true;
  }

  function fail(msg, extra) {
    throw new Error((msg ? msg + ': ' : '') + extra);
  }

  window.test = function (name, fn) { tests.push({ name: name, fn: fn }); };

  window.assert = {
    equal: function (actual, expected, msg) {
      if (actual !== expected) fail(msg, 'expected ' + fmt(expected) + ', got ' + fmt(actual));
    },
    deepEqual: function (actual, expected, msg) {
      if (!isDeepEqual(actual, expected)) fail(msg, 'expected ' + fmt(expected) + ', got ' + fmt(actual));
    },
    ok: function (value, msg) {
      if (!value) fail(msg, 'expected truthy, got ' + fmt(value));
    },
    throws: function (fn, pattern, msg) {
      var threw = false, err;
      try { fn(); } catch (e) { threw = true; err = e; }
      if (!threw) fail(msg, 'expected an error');
      if (pattern && !pattern.test(String(err && err.message))) fail(msg, 'error ' + fmt(String(err && err.message)) + ' does not match ' + pattern);
    }
  };

  window.runTests = async function () {
    var out = document.getElementById('out');
    var pass = 0, failed = 0, lines = [];
    for (var i = 0; i < tests.length; i++) {
      var t = tests[i];
      try {
        await t.fn();
        pass++;
        lines.push('ok   ' + t.name);
      } catch (e) {
        failed++;
        lines.push('FAIL ' + t.name + '\n       ' + ((e && e.message) || e));
      }
    }
    if (globalErrors.length) {
      failed++;
      lines.push('FAIL uncaught errors\n       ' + globalErrors.join('\n       '));
    }
    var total = tests.length + (globalErrors.length ? 1 : 0);
    lines.push('RESULT: ' + (failed ? 'FAIL' : 'PASS') + ' ' + pass + '/' + total);
    out.textContent = lines.join('\n');
    document.title = (failed ? 'FAIL ' : 'PASS ') + pass + '/' + total;
    document.body.setAttribute('data-done', '1');
  };
})();
