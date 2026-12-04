// Runs before the first paint (classic script, no module delay) so the opening screen is
// decided immediately: 's-mark' = just the logo while the Microsoft check runs, 's-full' = the full opening.
(function () {
  try {
    var r = document.documentElement;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (sessionStorage.getItem('myfyn.intro') === '1') return;
    r.classList.add(/[?&](code|error)=/.test(location.search) ? 's-full' : 's-mark');
  } catch (e) {}
})();
