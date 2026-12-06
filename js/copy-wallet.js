/*
 * Footer wallet: a small button that copies the Cardano address next to it.
 * The address itself stays plain, visible text; the button only reads it.
 * The button ships hidden and is shown here, so it never appears without JS.
 */
(function () {
    document.querySelectorAll('.copy-btn').forEach(function (btn) {
        var code = btn.parentElement.querySelector('code');
        var status = btn.parentElement.querySelector('.copy-status');
        if (!code) return;
        btn.hidden = false;
        var timer;

        function fallbackCopy(text) {
            // For browsers or pages (e.g. file://) without the async clipboard API
            var area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
            document.body.removeChild(area);
            return ok;
        }

        function show(ok) {
            btn.classList.toggle('copied', ok);
            if (status) status.textContent = ok ? 'Copied!' : 'Address selected, copy it manually';
            if (!ok) {
                // Couldn't copy: select the address so the visitor can copy it by hand
                var range = document.createRange();
                range.selectNodeContents(code);
                var sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            }
            clearTimeout(timer);
            timer = setTimeout(function () {
                btn.classList.remove('copied');
                if (status) status.textContent = '';
            }, ok ? 2000 : 4000);
        }

        btn.addEventListener('click', function () {
            var text = code.textContent.trim();
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(text).then(
                    function () { show(true); },
                    function () { show(fallbackCopy(text)); }
                );
            } else {
                show(fallbackCopy(text));
            }
        });
    });
})();
