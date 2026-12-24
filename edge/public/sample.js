// The sample's tabs: click one, or move between them with the arrow keys. Links and fold-outs need no script.
document.querySelectorAll('.screen [role=tablist]').forEach(function (bar) {
  var tabs = [].slice.call(bar.children);
  function open(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).classList.toggle('off', !on);
    });
  }
  bar.addEventListener('click', function (e) { var t = e.target.closest('[role=tab]'); if (t) { open(t); } });
  bar.addEventListener('keydown', function (e) {
    var i = tabs.indexOf(document.activeElement), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (n === undefined || i < 0) { return; }
    e.preventDefault(); n = tabs[(n + tabs.length) % tabs.length]; open(n); n.focus();
  });
});
