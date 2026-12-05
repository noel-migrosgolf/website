(function () {
  'use strict';

  var form = document.getElementById('form');
  var msg = document.getElementById('msg');
  var hint = document.getElementById('burger-hint');
  var done = document.getElementById('done');
  var btn = form.querySelector('button[type=submit]');

  var personen = form.elements.personen;
  var fleisch = form.elements.burger_fleisch;
  var vegi = form.elements.burger_vegi;

  function n(el) { var v = parseInt(el.value, 10); return isNaN(v) ? 0 : v; }

  function checkBurger() {
    var p = n(personen), sum = n(fleisch) + n(vegi);
    if (sum === p) {
      hint.textContent = p + (p === 1 ? ' Person, ' : ' Personen, ') + sum + ' Burger. Passt.';
      hint.classList.remove('bad');
      return true;
    }
    hint.textContent = 'Fleisch + Vegi = ' + sum + ', aber ihr seid ' + p + '. Bitte anpassen.';
    hint.classList.add('bad');
    return false;
  }

  // Wenn die Personenzahl ändert: Differenz automatisch bei Fleisch ausgleichen
  personen.addEventListener('input', function () {
    var p = Math.max(0, Math.min(10, n(personen)));
    var f = p - n(vegi);
    if (f >= 0) fleisch.value = f;
    checkBurger();
  });
  fleisch.addEventListener('input', checkBurger);
  vegi.addEventListener('input', checkBurger);
  checkBurger();

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    msg.textContent = '';

    var fields = [form.elements.name, form.elements.email, personen];
    var ok = true;
    fields.forEach(function (el) {
      var valid = el.checkValidity() && String(el.value).trim().length > 0;
      el.setAttribute('aria-invalid', valid ? 'false' : 'true');
      if (!valid) ok = false;
    });
    if (!ok) { msg.textContent = 'Bitte Name, E-Mail und Anzahl Personen prüfen.'; return; }
    if (!checkBurger()) { msg.textContent = 'Die Burger-Anzahl passt noch nicht.'; return; }

    var data = {
      name: form.elements.name.value,
      email: form.elements.email.value,
      personen: n(personen),
      burger_fleisch: n(fleisch),
      burger_vegi: n(vegi),
      turnier: form.elements.turnier.value,
      bemerkung: form.elements.bemerkung.value,
      website: form.elements.website.value
    };

    btn.disabled = true;
    btn.textContent = 'Wird gesendet …';

    fetch('/api/anmeldung', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (res) {
        if (res.ok) {
          form.hidden = true;
          done.hidden = false;
          done.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          msg.textContent = res.error || 'Da ging etwas schief. Bitte nochmals versuchen.';
        }
      })
      .catch(function () {
        msg.textContent = 'Keine Verbindung. Bitte nochmals versuchen.';
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = 'Anmelden';
      });
  });
})();
