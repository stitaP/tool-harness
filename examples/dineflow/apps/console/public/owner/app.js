// US0444: owner console — manual aggregator delivery order entry.
// With no aggregator API access configured (TODO_OWNER), the operator enters
// Swiggy/Zomato orders by hand and they go through the same delivery order
// creation flow the customer app uses: POST /api/online/orders type=delivery.
(function () {
  'use strict';

  var form = document.getElementById('manual-aggregator-order');
  var status = document.getElementById('manual-aggregator-status');
  if (!form) return;

  function say(msg, ok) {
    if (!status) return;
    status.textContent = msg;
    status.style.color = ok ? '#0a7d32' : '#b3261e';
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var data = new FormData(form);
    var linesRaw = String(data.get('lines') || '').trim();
    var lines;
    try {
      lines = JSON.parse(linesRaw);
    } catch (err) {
      say('Lines must be a JSON array, e.g. [{"itemId":"dosa","qty":2}]', false);
      return;
    }
    var body = {
      type: 'delivery',
      lines: lines,
      customer: {
        name: String(data.get('customerName') || '').trim(),
        phone: String(data.get('customerPhone') || '').trim(),
      },
      address: {
        text: String(data.get('address') || '').trim(),
        lat: Number(data.get('lat')),
        lng: Number(data.get('lng')),
      },
      source: 'aggregator-manual',
    };
    fetch('/api/online/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then(function (res) {
        return res.json().then(function (json) {
          return { ok: res.ok, json: json };
        });
      })
      .then(function (r) {
        if (r.ok) {
          say('Delivery order created: ' + r.json.orderId + ' (total ₹' + r.json.totalInr + ')', true);
          form.reset();
        } else {
          say('Rejected: ' + (r.json.error || 'unknown error'), false);
        }
      })
      .catch(function () {
        say('Network error — order not created', false);
      });
  });
})();
