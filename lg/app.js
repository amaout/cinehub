/* CinéHub pour TV LG (webOS 2 et plus) et Samsung (Tizen). ES5 uniquement : les moteurs de 2015 ne connaissent rien de plus récent. */
(function () {
  "use strict";
  var URL_CAT = "https://amaout.github.io/cinehub/catalogue.json";
  var HAUT = 340, LARG = 172, PAR_LIGNE = 7;
  var VERSION = "1.3.0";
  // Identifiants LG connus, variables selon l'année. S'y ajoutent les applis que la TV accepte de lister.
  var APPLIS = { "Netflix": ["netflix"], "Prime Video": ["amazon", "amazon.global"], "Disney+": ["com.disney.disneyplus-prod"], "Apple TV": ["com.apple.appletv"], "Plex": ["cdp-30"] };
  var ANCIENNE = !/Chrome\//.test(navigator.userAgent); // webOS 1 et 2
  var installees = null; // null tant que la TV n'a pas donné sa liste
  // Samsung : identifiants publics, variables selon la région et l'année, utilisés en secours
  var SAMSUNG = {
    "Netflix": ["3201907018807", "11101200001"], "Prime Video": ["3201910019365", "3201512006785"],
    "Disney+": ["3201901017640", "3202009021709", "3202204027038"], "Apple TV": ["3201807016597"], "HBO Max": ["3202301029760"],
    "Paramount+": ["3201710014981", "3202110025305"], "Crunchyroll": ["3202302030097"], "Plex": ["3201512006963"], "Pluto TV": ["3201808016802"]
  };
  var MOTS = { "Netflix": "netflix", "Prime Video": "prime video", "Disney+": "disney", "Canal+": "canal", "Apple TV": "apple tv", "Shahid": "shahid", "HBO Max": "hbo", "Paramount+": "paramount", "Crunchyroll": "crunchyroll", "ADN": "adn", "Mubi": "mubi", "Rakuten Viki": "viki", "france.tv": "france.tv", "ARTE": "arte", "TF1+": "tf1", "M6+": "m6", "Pluto TV": "pluto", "Plex": "plex", "Rakuten TV": "rakuten tv" };
  var TIZEN = !!(window.tizen && window.tizen.application);
  var ACCENTS = { "à": "a", "â": "a", "ä": "a", "á": "a", "ç": "c", "é": "e", "è": "e", "ê": "e", "ë": "e", "î": "i", "ï": "i", "í": "i", "ô": "o", "ö": "o", "ó": "o", "ù": "u", "û": "u", "ü": "u", "ú": "u", "ñ": "n", "œ": "oe" };

  function $(id) { return document.getElementById(id); }
  function lire(c) { try { return JSON.parse(localStorage.getItem(c)) || []; } catch (e) { return []; } }
  function ecrire(c, v) { try { localStorage.setItem(c, JSON.stringify(v)); } catch (e) { /* stockage plein ou refusé */ } }
  function norm(s) { return s.toLowerCase().replace(/[^\x00-\x7f]/g, function (c) { return ACCENTS[c] || c; }); }
  function el(cls, txt) { var d = document.createElement("div"); d.className = cls; if (txt) { d.appendChild(document.createTextNode(txt)); } return d; }
  function borne(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function deplacer(n, x, y) { var t = "translate(" + x + "px," + y + "px)"; n.style.webkitTransform = t; n.style.transform = t; }

  var T = {}, P = {}, tous = [], masques = lire("masques"), liste = lire("liste");
  var filtre = "Accueil", zone = "menu", iMenu = 0, lignes = [], l = 0, cols = [], cartes = {};
  var boutons = [], iB = 0, surLigne = null, minuterie, attente;

  function offres(t) { return t.o.filter(function (o) { return masques.indexOf(o.s) < 0; }); }
  function visible(c) { return T[c] && offres(T[c]).length > 0; }

  function affiche(t) {
    var h = 0, i, d = el("a"), s = document.createElement("span"), img;
    for (i = 0; i < t.t.length; i++) { h = (h * 31 + t.t.charCodeAt(i)) % 360; }
    d.style.background = "hsl(" + h + ",32%,27%)";
    s.appendChild(document.createTextNode(t.t)); d.appendChild(s);
    if (t.p) {
      img = document.createElement("img");
      img.onerror = function () {
        // Certificats de 2015 : second essai sans chiffrement, puis titre seul
        if (img.src.indexOf("https") === 0) { img.src = "http://image.tmdb.org/t/p/w185" + t.p; } else { img.style.display = "none"; }
      };
      img.src = "https://image.tmdb.org/t/p/w185" + t.p;
      d.appendChild(img);
    }
    return d;
  }

  /* ---- Menu ---- */
  function entrees() {
    return ["Accueil", "Films", "Séries", "Gratuit", "Ma liste"].concat(installees ? ["Sur cette TV"] : [], tous.filter(function (s) { return masques.indexOf(s) < 0; }), ["Choisir mes services"]);
  }
  function menu() {
    var m = $("menu"); m.innerHTML = "";
    entrees().forEach(function (f, i) {
      var b = el("b" + (f === filtre ? " on" : ""), f);
      b.onclick = function () { zone = "menu"; iMenu = i; valider(); };
      m.appendChild(b);
    });
    iMenu = borne(iMenu, 0, m.children.length - 1);
  }

  /* ---- Lignes de titres : seules celles proches de l'écran existent dans la page ---- */
  function calculer() {
    var q = norm($("q").value.replace(/^\s+|\s+$/g, "")), cles, i;
    lignes = [];
    if (!q && filtre === "Accueil") {
      tous.forEach(function (s) {
        var c = masques.indexOf(s) < 0 ? (P[s] || []).filter(visible) : [];
        if (c.length) { lignes.push({ t: s, c: c }); }
      });
    } else {
      cles = (!q && filtre === "Ma liste" ? liste : Object.keys(T)).filter(visible).filter(function (c) {
        var t = T[c];
        if (q) { return norm(t.t).indexOf(q) >= 0; }
        if (filtre === "Films") { return t.k === "film"; }
        if (filtre === "Séries") { return t.k !== "film"; }
        if (filtre === "Gratuit") { return offres(t).some(function (o) { return o.g; }); }
        if (filtre === "Ma liste") { return true; }
        if (filtre === "Sur cette TV") { return offres(t).some(surTV); }
        return t.o.some(function (o) { return o.s === filtre; });
      });
      for (i = 0; i < cles.length; i += PAR_LIGNE) {
        lignes.push({ t: i ? "" : (q ? cles.length + (cles.length > 1 ? " résultats" : " résultat") : filtre), c: cles.slice(i, i + PAR_LIGNE) });
      }
    }
    l = 0; cols = lignes.map(function () { return 0; }); cartes = {};
    $("corps").innerHTML = "";
    if (!lignes.length) {
      $("corps").appendChild(el("abs vide", q ? "Ce titre n'est pas encore dans le catalogue, qui s'enrichit chaque jour." :
        filtre === "Ma liste" ? "Ta liste est vide. Ouvre un titre puis choisis « Ajouter à ma liste »." : "Aucun titre pour le moment."));
      if (zone === "titres") { zone = "menu"; }
    }
  }
  function creerCarte(i, j) {
    var c = lignes[i].c[j], t = T[c], d = el("abs c");
    d.style.top = (i * HAUT + 44) + "px"; d.style.left = (48 + j * LARG) + "px";
    d.appendChild(affiche(t)); d.appendChild(el("n", t.t));
    d.appendChild(el("s", offres(t).map(function (o) { return o.s; }).join(", ")));
    d.onclick = function () { zone = "titres"; l = i; cols[i] = j; dessiner(); fiche(c); };
    return d;
  }
  function dessiner() {
    var garde = {}, i, j, k, dec, g, m = $("menu"), f, x;
    for (i = Math.max(0, l - 1); i <= Math.min(lignes.length - 1, l + 2); i++) {
      dec = Math.max(0, cols[i] - 5);
      k = "r" + i; garde[k] = 1;
      if (!cartes[k]) {
        g = el("abs"); g.style.cssText = "left:0;top:0"; cartes[k] = g; $("corps").appendChild(g);
        if (lignes[i].t) { x = el("abs rt", lignes[i].t); x.style.top = (i * HAUT + 4) + "px"; cartes["t" + i] = x; $("corps").appendChild(x); }
      }
      garde["t" + i] = 1;
      deplacer(cartes[k], -dec * LARG, 0);
      for (j = Math.max(0, dec - 1); j < Math.min(lignes[i].c.length, dec + 9); j++) {
        k = i + ":" + j; garde[k] = 1;
        if (!cartes[k]) { cartes[k] = creerCarte(i, j); cartes["r" + i].appendChild(cartes[k]); }
      }
    }
    for (k in cartes) { if (!garde[k]) { if (cartes[k].parentNode) { cartes[k].parentNode.removeChild(cartes[k]); } delete cartes[k]; } }
    deplacer($("corps"), 0, -l * HAUT);
    f = document.querySelectorAll(".f");
    for (i = 0; i < f.length; i++) { f[i].className = f[i].className.replace(/ ?\bf\b/, ""); }
    if (zone === "q") { $("q").className += " f"; }
    if (zone === "menu" && m.children[iMenu]) { m.children[iMenu].className += " f"; }
    if (zone === "titres" && cartes[l + ":" + cols[l]]) { cartes[l + ":" + cols[l]].firstChild.className += " f"; }
    if (zone === "boite" && boutons[iB]) { boutons[iB].className += " f"; dessinerQR(); }
    if (m.children[iMenu]) { deplacer(m, -borne(m.children[iMenu].offsetLeft - 500, 0, Math.max(0, m.offsetWidth - 1184)), 0); }
  }

  /* ---- Fenêtre : fiche d'un titre ou choix des services ---- */
  function bouton(txt, cls, parent, action) {
    var b = el("b" + (cls ? " " + cls : ""), txt), i = boutons.length;
    b.onclick = function () { iB = i; action(b); dessiner(); };
    boutons.push(b); parent.appendChild(b); return b;
  }
  function ouvrirBoite() { boutons = []; iB = 0; if (zone !== "boite") { surLigne = zone; } zone = "boite"; $("boite").innerHTML = ""; $("voile").style.display = "block"; }
  function fermerBoite() {
    $("voile").style.display = "none"; zone = surLigne;
    if (filtre === "Ma liste" && zone === "titres") { calculer(); }
    dessiner();
  }
  function fiche(c) {
    var t = T[c], x = el(""), p, r, act = el("");
    ouvrirBoite(); x.id = "txt";
    p = document.createElement("h2"); p.appendChild(document.createTextNode(t.t)); x.appendChild(p);
    p = document.createElement("p"); p.className = "s";
    p.appendChild(document.createTextNode([t.k === "film" ? "Film" : "Série", t.a, t.n ? t.n + " / 100" : 0].concat(t.g || []).filter(Boolean).join(" · "))); x.appendChild(p);
    r = document.createElement("p"); r.id = "res"; r.appendChild(document.createTextNode(t.d || "Pas de résumé disponible.")); x.appendChild(r);
    // Au plus 4 services ; ceux qui s'ouvrent directement sur la TV d'abord
    offres(t).filter(surTV).concat(offres(t).filter(function (o) { return !surTV(o); })).slice(0, 4).forEach(function (o) {
      bouton(libelle(o), "d", act, function () { if (surTV(o)) { regarder(o, t, c); } else { parTelephone(o, c); } }).offre = o;
    });
    function nom() { return liste.indexOf(c) < 0 ? "Ajouter à ma liste" : "Retirer de ma liste"; }
    bouton(nom(), "", act, function (b) {
      var i = liste.indexOf(c); if (i < 0) { liste.unshift(c); } else { liste.splice(i, 1); }
      ecrire("liste", liste); b.firstChild.nodeValue = nom();
    });
    bouton("Fermer", "", act, fermerBoite);
    x.appendChild(act); $("boite").appendChild(affiche(t)); $("boite").appendChild(x);
    r = el(""); r.id = "qr"; $("boite").appendChild(r); dessiner();
  }
  function trouver(s) { // applis installées dont le nom correspond au service
    return (installees || []).filter(function (a) {
      return (" " + norm(a.title || "").replace("mycanal", "canal")).indexOf(" " + MOTS[s]) >= 0;
    }).map(function (a) { return a.id; });
  }
  function surTV(o) { return TIZEN || (installees ? trouver(o.s).length > 0 : !!APPLIS[o.s]); }
  function libelle(o) { return surTV(o) ? "Regarder sur " + o.s : o.s + " avec mon téléphone"; }

  function codeQR(texte, taille) {
    var q = window.qrcode(0, "L"), c = document.createElement("canvas"), g = c.getContext("2d"), n, m, p, i, j;
    q.addData(texte); q.make(); n = q.getModuleCount(); m = Math.floor(taille / (n + 8)); p = Math.floor((taille - n * m) / 2);
    c.width = c.height = taille;
    g.fillStyle = "#fff"; g.fillRect(0, 0, taille, taille); g.fillStyle = "#000";
    for (i = 0; i < n; i++) { for (j = 0; j < n; j++) { if (q.isDark(i, j)) { g.fillRect(p + j * m, p + i * m, m, m); } } }
    return c;
  }
  /* QR code du service sélectionné : le téléphone ouvre le titre dans l'appli du service */
  function dessinerQR() {
    var o = boutons[iB] && boutons[iB].offre, z = $("qr"), n, c, p;
    if (!z || !o || z.lien === o.u) { return; }
    z.lien = o.u; z.innerHTML = "";
    c = codeQR(o.u, 200);
    z.appendChild(c);
    p = document.createElement("p"); n = document.createElement("b");
    n.appendChild(document.createTextNode(o.s)); p.appendChild(n);
    p.appendChild(document.createTextNode("Scanne pour l'ouvrir sur ton téléphone"));
    z.appendChild(p);
  }
  function services() {
    ouvrirBoite();
    var h = document.createElement("h2"); h.appendChild(document.createTextNode("Mes services")); h.style.margin = "0 0 20px"; $("boite").appendChild(h);
    tous.forEach(function (s) {
      bouton(s, masques.indexOf(s) < 0 ? "on" : "", $("boite"), function (b) {
        var i = masques.indexOf(s); if (i < 0) { masques.push(s); } else { masques.splice(i, 1); }
        ecrire("masques", masques); b.className = "b" + (i < 0 ? "" : " on");
      });
    });
    var v = document.createElement("p"), noms = tous.filter(function (s) { return trouver(s).length; });
    v.className = "abs s"; v.style.cssText = "left:32px;right:32px;bottom:16px;white-space:normal";
    v.appendChild(document.createTextNode("CinéHub " + VERSION + (TIZEN ? "" : installees ? " · Services installés sur cette TV : " + (noms.join(", ") || "aucun") : " · La TV ne donne pas la liste de ses applis")));
    $("boite").appendChild(v);
    bouton("Fermer", "", $("boite"), function () {
      fermerBoite(); filtre = "Accueil"; zone = "menu"; iMenu = 0; menu(); calculer();
    });
    dessiner();
  }
  function message(t) {
    var m = $("msg"); m.innerHTML = ""; m.appendChild(document.createTextNode(t)); m.style.display = "block";
    clearTimeout(minuterie); minuterie = setTimeout(function () { m.style.display = "none"; }, 6000);
  }

  /* ---- Lancement de l'appli du service ---- */
  function regarderSamsung(o, t) {
    function echec() { message(o.s + " n'a pas pu s'ouvrir. Lance-le depuis l'accueil de la TV, puis cherche « " + t.t + " »."); }
    function essayer(ids) {
      if (!ids.length) { echec(); return; }
      try { window.tizen.application.launch(ids[0], function () {}, function () { essayer(ids.slice(1)); }); } catch (e) { essayer(ids.slice(1)); }
    }
    var connus = SAMSUNG[o.s] || [];
    // Cherche d'abord l'appli par son nom parmi celles installées, puis essaie les identifiants connus
    try {
      window.tizen.application.getAppsInfo(function (apps) {
        var trouves = [], i;
        for (i = 0; i < apps.length; i++) { if ((" " + norm(apps[i].name || "").replace("mycanal", "canal")).indexOf(" " + MOTS[o.s]) >= 0) { trouves.push(apps[i].id); } }
        essayer(trouves.concat(connus));
      }, function () { essayer(connus); });
    } catch (e) { essayer(connus); }
  }
  function regarder(o, t, c) {
    if (TIZEN) { regarderSamsung(o, t); return; }
    var ids = trouver(o.s), n = /title\/(\d+)/.exec(o.u);
    (APPLIS[o.s] || []).forEach(function (i) { if (ids.indexOf(i) < 0) { ids.push(i); } });
    function suivante() {
      var id = ids.shift(), param = { id: id };
      if (!id) {
        parTelephone(o, c);
        message(o.s + " n'est pas sur cette TV. Utilise ton téléphone, ou essaie de l'installer.");
        return;
      }
      if (id === "netflix" && n) { param.params = { contentTarget: "m=" + encodeURIComponent("http://api.netflix.com/catalog/titles/movies/" + n[1]) + "&source_type=4" }; }
      appelTV("launch", param, function () {}, suivante);
    }
    suivante();
  }
  /* L'appli manque sur la TV : le téléphone ouvre le titre, puis son écran s'affiche sur la TV (Miracast) */
  function parTelephone(o, c) {
    var b = $("boite"), n, act = el("abs"), etapes = ["Scanne ce code : " + o.s + " s'ouvre sur ton téléphone.",
      "Ici, choisis « Afficher mon téléphone sur la TV ».",
      "Sur le téléphone, ouvre Smart View (ou Partage d'écran) et choisis cette TV.",
      "Accepte la demande sur la TV si elle apparaît, puis lance la lecture."];
    ouvrirBoite();
    n = document.createElement("h2"); n.style.cssText = "margin:0;font-size:30px";
    n.appendChild(document.createTextNode(o.s + " sur la TV avec ton téléphone")); b.appendChild(n);
    n = codeQR(o.u, 280); n.className = "abs"; n.style.cssText = "left:32px;top:96px;border-radius:8px"; b.appendChild(n);
    n = document.createElement("ol"); n.className = "abs"; n.style.cssText = "left:344px;top:88px;width:600px;margin:0;padding-left:32px;font-size:24px;line-height:1.35";
    etapes.forEach(function (e) { var x = document.createElement("li"); x.style.marginBottom = "12px"; x.appendChild(document.createTextNode(e)); n.appendChild(x); });
    b.appendChild(n);
    if (!o.g) {
      n = el("abs s", "Image noire avec du son ? " + o.s + " bloque la recopie d'écran. Il faut alors son appli sur la TV ou sur un boîtier.");
      n.style.cssText = "left:32px;width:930px;top:404px;font-size:20px;white-space:normal"; b.appendChild(n);
    }
    act.style.cssText = "left:32px;width:940px;top:476px"; b.appendChild(act);
    bouton("Afficher mon téléphone sur la TV", "d", act, function () {
      appelTV("launch", { id: "com.webos.app.miracast" }, function () {}, function () { message("Ouvre « Screen Share » depuis l'accueil de la TV, puis connecte ton téléphone."); });
    });
    if (o.g) { bouton("Navigateur TV", "", act, function () { naviguer(o); }); }
    bouton("Installer " + o.s, "", act, function () { magasin(o); });
    bouton("Retour", "", act, function () { fiche(c); });
    dessiner();
  }
  /* Aucune appli ne peut en installer une autre : on ouvre le magasin LG, l'installation s'y valide */
  function magasin(o) {
    var id = (APPLIS[o.s] || [])[0], param = { id: "com.webos.app.discovery" };
    if (ANCIENNE && o.s === "Disney+") { message("Disney+ demande une TV webOS 3 ou plus. Scanne le QR code avec ton téléphone."); return; }
    if (id) { param.params = { query: "category/GAME_APPS/" + id }; }
    message("Ouverture du LG Content Store : cherche « " + o.s + " », installe l'appli, puis reviens dans CinéHub.");
    setTimeout(function () {
      appelTV("launch", param, function () {}, function () { message("Le LG Content Store n'a pas pu s'ouvrir. Lance-le depuis l'accueil de la TV et cherche « " + o.s + " »."); });
    }, 3000);
  }
  function naviguer(o) {
    appelTV("launch", { id: "com.webos.app.browser", params: { target: o.u } }, function () {}, function () { message("Le navigateur de la TV n'a pas pu s'ouvrir. Scanne le QR code avec ton téléphone."); });
  }
  /* Appel au système LG : « luna » puis « palm », selon l'âge de la TV */
  var ponts = [];
  function appelTV(methode, param, ok, echec) {
    var Pont = window.WebOSServiceBridge || window.PalmServiceBridge;
    if (!Pont) { echec(); return; }
    function essai(prefixe, suite) {
      var pont = new Pont(), fini = false;
      ponts.push(pont); if (ponts.length > 8) { ponts.shift(); } // sans référence, le pont disparaît avant la réponse
      pont.onservicecallback = function (rep) {
        var r; if (fini) { return; } fini = true;
        try { r = JSON.parse(rep); } catch (e) { r = { returnValue: false }; }
        if (r.returnValue === false || r.errorCode) { suite(); } else { ok(r); }
      };
      pont.call(prefixe + "://com.webos.applicationManager/" + methode, JSON.stringify(param));
    }
    essai("luna", function () { essai("palm", echec); });
  }
  function detecter() {
    function recu(r) {
      var a = r.launchPoints || r.apps;
      if (!a || !a.length) { return; }
      installees = a.map(function (x) { return { id: x.id, title: x.title || "" }; });
      if (zone === "menu") { menu(); dessiner(); }
    }
    if (!TIZEN) { appelTV("listLaunchPoints", {}, recu, function () { appelTV("listApps", {}, recu, function () {}); }); }
  }

  /* ---- Télécommande ---- */
  function valider() {
    if (zone === "q") { $("q").focus(); return; }
    if (zone === "boite") { boutons[iB].onclick(); return; }
    if (zone === "titres") { fiche(lignes[l].c[cols[l]]); return; }
    var f = entrees()[iMenu];
    if (f === "Choisir mes services") { services(); return; }
    filtre = f; $("q").value = ""; menu(); calculer(); dessiner();
  }
  function voisin(sens) { // bouton le plus proche sur la rangée du dessus ou du dessous
    var a = boutons[iB], y = a.offsetTop, x = a.offsetLeft + a.offsetWidth / 2, best = -1, score = 1e9;
    boutons.forEach(function (b, i) {
      var dy = (b.offsetTop - y) * sens, v;
      if (dy > 5) { v = dy * 10 + Math.abs(b.offsetLeft + b.offsetWidth / 2 - x); if (v < score) { score = v; best = i; } }
    });
    return best < 0 ? iB : best;
  }
  function bouger(dx, dy) {
    if (zone === "boite") { iB = dy ? voisin(dy) : borne(iB + dx, 0, boutons.length - 1); }
    else if (zone === "q") { if (dy > 0) { zone = "menu"; } }
    else if (zone === "menu") {
      if (dx) { iMenu = borne(iMenu + dx, 0, $("menu").children.length - 1); }
      else if (dy < 0) { zone = "q"; }
      else if (lignes.length) { zone = "titres"; }
    } else if (dx) { cols[l] = borne(cols[l] + dx, 0, lignes[l].c.length - 1); }
    else if (dy < 0 && l === 0) { zone = "menu"; }
    else {
      var avant = cols[l]; l = borne(l + dy, 0, lignes.length - 1);
      if (filtre !== "Accueil" || $("q").value) { cols[l] = borne(avant, 0, lignes[l].c.length - 1); }
    }
    dessiner();
  }
  function retour() {
    if (zone === "boite") { boutons[boutons.length - 1].onclick(); return; }
    if ($("q").value || filtre !== "Accueil" || zone === "titres") {
      if (filtre !== "Accueil" || $("q").value) { filtre = "Accueil"; $("q").value = ""; menu(); calculer(); }
      l = 0; iMenu = 0; zone = "menu"; dessiner(); return;
    }
    if (TIZEN) { window.tizen.application.getCurrentApplication().exit(); return; }
    if (window.PalmSystem && window.PalmSystem.platformBack) { window.PalmSystem.platformBack(); } else { window.close(); }
  }
  document.addEventListener("keydown", function (e) {
    var k = e.keyCode, saisie = document.activeElement === $("q");
    if (saisie && (k === 37 || k === 39 || k === 8)) { return; }
    if (saisie && (k === 13 || k === 38 || k === 40 || k === 461 || k === 10009 || k === 65376 || k === 65385 || k === 27)) {
      e.preventDefault(); $("q").blur(); zone = lignes.length && k !== 38 ? "titres" : "menu"; dessiner(); return;
    }
    if (k === 37) { bouger(-1, 0); } else if (k === 39) { bouger(1, 0); }
    else if (k === 38) { bouger(0, -1); } else if (k === 40) { bouger(0, 1); }
    else if (k === 13) { valider(); } else if (k === 461 || k === 10009 || k === 27) { retour(); }
    else { return; }
    e.preventDefault();
  }, false);
  $("q").addEventListener("focus", function () { zone = "q"; dessiner(); }, false);
  $("q").addEventListener("input", function () {
    clearTimeout(attente); attente = setTimeout(function () { calculer(); dessiner(); }, 300);
  }, false);
  var derniere = 0;
  function molette(e) {
    var d = e.deltaY || -e.wheelDelta, maintenant = Date.now();
    if (zone === "boite" || !lignes.length || maintenant - derniere < 200) { return; }
    derniere = maintenant; zone = "titres"; l = borne(l + (d > 0 ? 1 : -1), 0, lignes.length - 1); dessiner();
  }
  document.addEventListener("onwheel" in document ? "wheel" : "mousewheel", molette, false);

  // La page est dessinée en 1280 x 720 : on l'agrandit sur les écrans en 1920 x 1080
  if (window.innerWidth > 1280) { document.body.style.zoom = window.innerWidth / 1280; }

  /* ---- Données : copie embarquée tout de suite, puis catalogue du jour ---- */
  function charger(j) {
    T = j.titres; P = j.populaires; tous = Object.keys(P); menu(); calculer(); dessiner();
  }
  if (window.CATALOGUE) { charger(window.CATALOGUE); }
  var x = new XMLHttpRequest();
  x.open("GET", URL_CAT, true);
  x.onload = function () {
    var j; if (x.status !== 200) { return; }
    try { j = JSON.parse(x.responseText); } catch (e) { return; }
    if (!window.CATALOGUE || j.maj !== window.CATALOGUE.maj) {
      // Ne pas bousculer l'écran si la personne navigue déjà
      if (zone === "menu" && filtre === "Accueil" && !$("q").value) { charger(j); } else { T = j.titres; P = j.populaires; calculer(); if (zone === "boite") { surLigne = "menu"; } else if (zone === "titres" && !lignes.length) { zone = "menu"; } dessiner(); }
    }
  };
  x.send();
  detecter();
  // De retour du magasin : l'appli vient peut-être d'être installée
  ["visibilitychange", "webkitvisibilitychange"].forEach(function (n) {
    document.addEventListener(n, function () { if (!(document.hidden || document.webkitHidden)) { detecter(); } }, false);
  });
}());
