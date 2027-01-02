// Shows the away notice only between its first and last day, by New York time.
(function () {
  var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  Array.prototype.forEach.call(document.querySelectorAll('.site-notice'), function (el) {
    var from = el.getAttribute('data-from'), until = el.getAttribute('data-until');
    el.hidden = Boolean((from && today < from) || (until && today > until));
  });
})();
