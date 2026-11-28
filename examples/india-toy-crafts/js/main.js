// Mark the current page's nav link with aria-current="page".
(function () {
  var links = document.querySelectorAll('nav a[href]');
  var current = window.location.pathname.split('/').pop() || 'index.html';
  links.forEach(function (link) {
    if (link.getAttribute('href') === current) {
      link.setAttribute('aria-current', 'page');
    }
  });
})();
