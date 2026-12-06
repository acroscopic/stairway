/*
 * Spam-resistant email link. The page source never contains the address:
 * it ships as reversed pieces in data attributes, with a plain-words
 * fallback ("alethyon at Gmail") for anyone without JavaScript. Here the
 * pieces are put back together into a working mailto link.
 */
(function () {
    function flip(s) { return s.split('').reverse().join(''); }

    document.querySelectorAll('.js-email').forEach(function (link) {
        var user = flip(link.getAttribute('data-u') || '');
        var host = flip(link.getAttribute('data-d') || '');
        if (!user || !host) return;
        var address = user + '@' + host;
        link.setAttribute('href', 'mai' + 'lto:' + address);
        var label = link.querySelector('.link-text');
        if (label) label.textContent = address;
    });
})();
