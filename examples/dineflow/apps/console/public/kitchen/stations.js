// US0428: Kitchen station configuration screen (epic MF042).
// Plain HTML/JS console screen under apps/console/public/kitchen/.
// Renders all station groups (tandoor, curry, Chinese wok, grill,
// dosa/tiffin, beverages, desserts), lets the kitchen manager set each
// station active/paused, assign cooks by skill, and persists the
// configuration through the server module src/server/kitchen/stations.ts.
//
// Server API (same origin):
//   GET  /api/kitchen/stations            -> { groups, cooks }
//   POST /api/kitchen/stations/state      -> { stationId, state }        (active|paused)
//   POST /api/kitchen/stations/assign     -> { stationId, cookId }
//   POST /api/kitchen/stations/unassign   -> { stationId, cookId }
//   POST /api/kitchen/stations/reset      -> restore defaults, clear overrides
// Live updates arrive over the shared SSE channel (/api/events).

(function () {
  'use strict';

  var grid = document.getElementById('station-grid');
  var statusLine = document.getElementById('station-status');
  var resetBtn = document.getElementById('station-reset');
  var allCooks = [];

  function say(msg) {
    if (statusLine) statusLine.textContent = msg;
  }

  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function cookName(id) {
    var c = allCooks.find(function (x) { return x.id === id; });
    return c ? c.name + ' (' + id + ')' : id;
  }

  function render(groups) {
    if (!grid) return;
    grid.innerHTML = '';
    groups.forEach(function (g) {
      var card = document.createElement('section');
      card.className = 'station-card ' + (g.paused ? 'paused' : 'active');
      card.dataset.stationId = g.id;

      var title = document.createElement('h3');
      title.textContent = g.label;
      card.appendChild(title);

      var cuisine = document.createElement('p');
      cuisine.className = 'station-cuisine';
      cuisine.textContent = g.cuisine || '';
      card.appendChild(cuisine);

      var state = document.createElement('p');
      state.className = 'station-state';
      state.textContent = g.state === 'paused' ? 'Paused — no new allotment' : 'Active';
      card.appendChild(state);

      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'station-toggle';
      toggle.textContent = g.paused ? 'Set active' : 'Pause station';
      toggle.addEventListener('click', function () {
        post('/api/kitchen/stations/state', {
          stationId: g.id,
          state: g.paused ? 'active' : 'paused',
        })
          .then(load)
          .then(function () { say(g.label + ' is now ' + (g.paused ? 'active' : 'paused')); })
          .catch(function (e) { say('Failed: ' + e.message); });
      });
      card.appendChild(toggle);

      var cooks = document.createElement('ul');
      cooks.className = 'station-cooks';
      g.assignedCooks.forEach(function (id) {
        var li = document.createElement('li');
        li.textContent = cookName(id) + ' ';
        var rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = 'Remove';
        rm.addEventListener('click', function () {
          post('/api/kitchen/stations/unassign', { stationId: g.id, cookId: id })
            .then(load)
            .catch(function (e) { say('Failed: ' + e.message); });
        });
        li.appendChild(rm);
        cooks.appendChild(li);
      });
      card.appendChild(cooks);

      var picker = document.createElement('select');
      picker.className = 'cook-picker';
      var placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Assign cook by skill…';
      picker.appendChild(placeholder);
      allCooks.forEach(function (c) {
        var opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name + ' — ' + c.skills.map(function (s) { return s.stationId; }).join(', ');
        picker.appendChild(opt);
      });
      card.appendChild(picker);

      var assignBtn = document.createElement('button');
      assignBtn.type = 'button';
      assignBtn.textContent = 'Assign';
      assignBtn.addEventListener('click', function () {
        if (!picker.value) return;
        post('/api/kitchen/stations/assign', { stationId: g.id, cookId: picker.value })
          .then(function (res) {
            if (res && res.ok === false) say(res.reason || 'Assignment rejected');
            return load();
          })
          .catch(function (e) { say('Failed: ' + e.message); });
      });
      card.appendChild(assignBtn);

      grid.appendChild(card);
    });
  }

  function load() {
    return fetch('/api/kitchen/stations')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        allCooks = data.cooks || [];
        render(data.groups || []);
        say((data.groups || []).length + ' station groups loaded');
      })
      .catch(function (e) { say('Failed to load stations: ' + e.message); });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      post('/api/kitchen/stations/reset', {})
        .then(load)
        .then(function () { say('Default station configuration restored'); })
        .catch(function (e) { say('Failed: ' + e.message); });
    });
  }

  // Live updates over the shared SSE channel.
  if (typeof EventSource !== 'undefined') {
    try {
      var events = new EventSource('/api/events');
      events.addEventListener('kitchen-stations', function () { load(); });
    } catch (e) { /* SSE optional */ }
  }

  load();
})();
