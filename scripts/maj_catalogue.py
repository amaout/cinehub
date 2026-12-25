"""Met à jour site/catalogue.json. Lancé une fois par jour par GitHub Actions.

RAPIDAPI_KEY : Streaming Availability API (obligatoire, 1 000 requêtes/mois)
TMDB_KEY     : TMDB (facultatif ; ajoute les affiches et le catalogue Shahid)
"""
import datetime, json, os, pathlib, sys, urllib.error, urllib.parse, urllib.request

RACINE = pathlib.Path(__file__).resolve().parent.parent
SORTIE = RACINE / "site" / "catalogue.json"
ETAT = RACINE / "etat.json"
HOTE = "streaming-availability.p.rapidapi.com"
MAX_REQUETES = 30      # par lancement : 30 x 31 = 930 par mois
JOURS_GARDES = 45      # un titre non revu depuis ce délai est retiré

# nom affiché : mot cherché dans la liste officielle des services français
SERVICES = {
    "Netflix": "netflix", "Prime Video": "prime", "Disney+": "disney", "Canal+": "canal",
    "Apple TV": "apple", "HBO Max": "hbo", "Paramount+": "paramount",
    "Crunchyroll": "crunchyroll", "ADN": "adn", "Mubi": "mubi", "Rakuten Viki": "viki",
    "france.tv": "france.tv", "ARTE": "arte", "TF1+": "tf1", "M6+": "m6",
    "Pluto TV": "pluto", "Plex": "plex", "Rakuten TV": "rakuten tv",
}
AUJ = datetime.date.today()
requetes = 0


def lire(url, entetes=None):
    req = urllib.request.Request(url, headers={"User-Agent": "cinehub", **(entetes or {})})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def api(chemin, **params):
    global requetes
    requetes += 1
    return lire(f"https://{HOTE}{chemin}?{urllib.parse.urlencode(params)}",
                {"X-RapidAPI-Key": os.environ["RAPIDAPI_KEY"].strip(), "X-RapidAPI-Host": HOTE})


def tmdb(chemin, **params):
    cle = os.environ["TMDB_KEY"].strip()
    entetes = {}
    if len(cle) > 40:
        entetes["Authorization"] = f"Bearer {cle}"
    else:
        params["api_key"] = cle
    params.setdefault("language", "fr-FR")
    return lire(f"https://api.themoviedb.org/3{chemin}?{urllib.parse.urlencode(params)}", entetes)


def charger(chemin, defaut):
    return json.loads(chemin.read_text(encoding="utf-8")) if chemin.exists() else defaut


def ajouter(titres, show, noms):
    """noms : id API -> nom affiché"""
    offres = {}
    for o in show.get("streamingOptions", {}).get("fr", []):
        nom = noms.get(o["service"]["id"])
        if nom and o.get("type") in ("subscription", "free") and o.get("link"):
            offres.setdefault(nom, {"s": nom, "u": o["link"], "g": o["type"] == "free"})
    if not offres:
        return
    cle = show.get("tmdbId") or show["id"]
    ancien = titres.get(cle, {})
    # Shahid vient de TMDB : on conserve son offre, sinon elle serait écrasée ici
    for o in ancien.get("o", []):
        if o["s"] == "Shahid":
            offres.setdefault("Shahid", o)
    titres[cle] = {
        "t": show["title"], "a": show.get("releaseYear") or show.get("firstAirYear"),
        "k": "film" if show.get("showType") == "movie" else "série",
        "n": show.get("rating"), "d": show.get("overview") or "",
        "g": [g["name"] for g in show.get("genres", [])][:3],
        "p": ancien.get("p"), "o": list(offres.values()), "v": AUJ.isoformat(),
    }


def streaming(titres, etat):
    officiels = api("/countries/fr")["services"]
    noms, catalogues = {}, {}
    for nom, mot in SERVICES.items():
        s = next((x for x in officiels if mot in f"{x['id']} {x['name']}".lower()
                  and x["id"] not in noms), None)
        if not s:
            print("Service absent :", nom)
            continue
        types = s.get("streamingOptionTypes", {})
        noms[s["id"]] = nom
        catalogues[nom] = ",".join(f"{s['id']}.{t}" for t in ("subscription", "free")
                                   if types.get(t)) or s["id"]

    populaires = {}
    for nom, cat in catalogues.items():
        try:
            shows = api("/shows/search/filters", country="fr", catalogs=cat, output_language="fr",
                        order_by="popularity_1week").get("shows", [])
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):
                raise
            print(f"{nom} : HTTP {e.code}")
            continue
        populaires[nom] = [s.get("tmdbId") or s["id"] for s in shows]
        for show in shows:
            ajouter(titres, show, noms)

    # Le reste du quota sert à parcourir le fond de catalogue, un service après l'autre
    curseurs, ordre = etat.setdefault("curseurs", {}), list(catalogues)
    i = etat.get("tour", 0)
    while ordre and requetes < MAX_REQUETES:
        nom = ordre[i % len(ordre)]
        i += 1
        params = {"cursor": curseurs[nom]} if curseurs.get(nom) else {}
        try:
            page = api("/shows/search/filters", country="fr", catalogs=catalogues[nom],
                       output_language="fr", order_by="popularity_alltime", **params)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429):
                raise
            curseurs.pop(nom, None)
            continue
        for show in page.get("shows", []):
            ajouter(titres, show, noms)
        curseurs[nom] = page.get("nextCursor") if page.get("hasMore") else None
    etat["tour"] = i % len(ordre) if ordre else 0
    return populaires


def shahid(titres):
    fournisseurs = tmdb("/watch/providers/tv", watch_region="FR")["results"]
    ids = [str(p["provider_id"]) for p in fournisseurs if "shahid" in p["provider_name"].lower()]
    if not ids:
        print("Shahid absent de TMDB pour la France")
        return []
    populaires = []
    for sorte, k in (("tv", "série"), ("movie", "film")):
        genres = {g["id"]: g["name"] for g in tmdb(f"/genre/{sorte}/list")["genres"]}
        for page in range(1, 11):
            rep = tmdb(f"/discover/{sorte}", watch_region="FR", page=page,
                       with_watch_providers="|".join(ids), sort_by="popularity.desc")
            for x in rep["results"]:
                cle, nom = f"{sorte}/{x['id']}", x.get("name") or x.get("title")
                offre = {"s": "Shahid", "g": False, "r": True,
                         "u": "https://shahid.mbc.net/fr/search?" + urllib.parse.urlencode({"term": nom}, quote_via=urllib.parse.quote)}
                t = titres.setdefault(cle, {
                    "t": nom, "k": k, "n": round((x.get("vote_average") or 0) * 10) or None,
                    "a": int((x.get("first_air_date") or x.get("release_date") or "0")[:4] or 0) or None,
                    "d": x.get("overview") or "", "o": [],
                    "g": [genres[g] for g in x.get("genre_ids", []) if g in genres][:3]})
                t["o"] = [o for o in t["o"] if o["s"] != "Shahid"] + [offre]
                t["p"], t["v"] = x.get("poster_path") or t.get("p"), AUJ.isoformat()
                if page == 1 and sorte == "tv":
                    populaires.append(cle)
            if page >= rep["total_pages"]:
                break
    return populaires


def affiches(titres):
    for cle, t in titres.items():
        if t.get("p") or t.get("px") or not cle.startswith(("tv/", "movie/")):
            continue
        try:
            t["p"] = tmdb(f"/{cle}").get("poster_path")
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
        if not t["p"]:
            t["px"] = 1    # pas d'affiche : ne plus redemander


def main():
    if not os.environ.get("RAPIDAPI_KEY", "").strip():
        sys.exit("Secret RAPIDAPI_KEY absent")
    ancien, etat = charger(SORTIE, {}), charger(ETAT, {})
    titres = ancien.get("titres", {})
    populaires = ancien.get("populaires", {})
    populaires.update(streaming(titres, etat))
    if os.environ.get("TMDB_KEY", "").strip():
        populaires["Shahid"] = shahid(titres)
        affiches(titres)
    else:
        print("TMDB_KEY absent : pas d'affiches ni de Shahid")

    limite = (AUJ - datetime.timedelta(days=JOURS_GARDES)).isoformat()
    titres = {k: t for k, t in titres.items() if t["v"] >= limite}
    populaires = {n: [c for c in l if c in titres] for n, l in populaires.items()}
    SORTIE.write_text(json.dumps({"maj": AUJ.isoformat(), "populaires": populaires, "titres": titres},
                                 ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    ETAT.write_text(json.dumps(etat), encoding="utf-8")
    print(f"{len(titres)} titres, {requetes} requêtes")


if __name__ == "__main__":
    main()
