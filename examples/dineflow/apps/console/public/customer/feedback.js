// US0442: Customer feedback screen — submit a 1-5 rating plus an optional
// comment for an order (one feedback per order). Talks to /api/feedback.
(function () {
  "use strict";

  var form = document.getElementById("feedback-form");
  var orderInput = document.getElementById("feedback-order-id");
  var ratingInput = document.getElementById("feedback-rating");
  var commentInput = document.getElementById("feedback-comment");
  var status = document.getElementById("feedback-status");
  var list = document.getElementById("feedback-list");

  function say(msg, ok) {
    if (!status) return;
    status.textContent = msg;
    status.className = ok ? "ok" : "error";
  }

  async function loadList() {
    if (!list) return;
    try {
      var res = await fetch("/api/feedback");
      if (!res.ok) return;
      var rows = await res.json();
      list.innerHTML = "";
      rows.forEach(function (r) {
        var li = document.createElement("li");
        li.textContent = r.orderId + " — " + r.rating + "/5" + (r.comment ? " — " + r.comment : "");
        list.appendChild(li);
      });
    } catch (e) {
      /* list is best-effort */
    }
  }

  if (form) {
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var body = {
        orderId: orderInput.value.trim(),
        rating: Number(ratingInput.value),
        comment: commentInput.value.trim() || undefined,
      };
      try {
        var res = await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok) {
          say("Thank you! Your feedback was saved.", true);
          form.reset();
          loadList();
        } else {
          say(data.error || "Could not save feedback (" + res.status + ").", false);
        }
      } catch (e) {
        say("Network error: " + e.message, false);
      }
    });
  }

  loadList();
})();
