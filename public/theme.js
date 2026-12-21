// Applies the saved theme before first paint. Classic script, same origin, no inline code.
try { var t = localStorage.getItem("collet:theme"); if (t === "light" || t === "dark") document.documentElement.style.colorScheme = t; } catch (e) {}
