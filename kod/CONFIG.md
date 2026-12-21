# Origo server configuration

### Basic configuration
The configuration of Origo server are split in to two files conf/config.js and conf/dbconfig.js

Both files are a text that makes up a json object. The difference is that dbconfig.js concerns anything that is related to database and config.js contains the other services which is not directly a database.

Since the text in conf/config.js and conf/dbconfig.js are parsed to a JSON object it's important that it is correct JSON syntax in the text otherwise it will fail.

### Configuration options
Configuration explained for the following services:

- ConvertToGeojson - translates a none standard json to GeoJSON FeatureCollection.

		converts - an array which holds one or more configurations of objects that is to be converted.

		name - a unique name for the converting which is used to call on it from the front end.

		url - the url to the JSON which is to be converted.

		title - the title that is used as name in the GeoJSON FeatureCollection.

		arrayOfObjects - the name of the array object in the JSON that holds the objects that is to be converted.

		geometry - the name of the object in the JSON that holds the obects geometry.

		geometry_type - the type of the geometry, values can be Point, LineString, Polygon, MultiPoint, MultiLineString, and MultiPolygon.

		geometry_format - the format of the geometry, values can for now be Array or GeometryCollections.

		properties - an array with the names of the objects which should be transferred into properties of the feature in the GeoJSON.

		encoding - the charcter encoding of the JSON if not the standard for GeoJSON which is UTF-8, UTF-16, or UTF-32. Is only needed if encoding isn't UTF-8, UTF-16, or UTF-32 otherwise it's optional.

- IoTProxy - translates data in NGSI-LD standard to GeoJSON FeatureCollection.

If you have data from IoT sensors in NGSI-LD standard and want to read it directly in Origo as a GeoJSON use this service to setup a translation. Read more about NGSI-LD in [NGSI-LD FAQ](https://fiware-datamodels.readthedocs.io/en/latest/ngsi-ld_faq/index.html)

		services - an array which holds one or more configurations of type of sensor data to be retrieved.

		name - a unique name for the service which is used to call on it from the front end.

		url - the url to the JSON which is to be converted.

		title - the title that is used as name in the GeoJSON FeatureCollection.

		properties - an array with the names of the objects which should be transferred into properties of the feature in the GeoJSON.

- Overpass - get data from OpenStreetMap through the Overpass API.

A typical query can be to get all nodes tagged with some key within a area limited by a bounding box. Test your queries in [overpass turbo](https://overpass-turbo.eu/) Read more about [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API). The answer is turned into GeoJSON in the same format as [osmtogeojson](https://github.com/tyrasd/osmtogeojson): nodes become points and ways lines or polygons. Multipolygon and boundary relations do not become polygons; their ways come out as separate features.

		url - optional, the Overpass API to use. Default https://overpass-api.de/api/interpreter

		user_agent - optional, the User-Agent sent to Overpass. Default origoserver. overpass-api.de refuses requests without a User-Agent of their own.

		timeout_ms - optional, how long to wait for Overpass. Default 120000

		queries - an array which holds one or more query objects that retrieves data from OpenStreetMap.

		name - a unique name for the query which is used to call on it from the front end.

		query - a overpass query which is passed to the API. Test the query in overpass turbo and make sure it's on a single row in the config. The query must ask for JSON with [out:json], and the shortcuts of overpass turbo such as {{geocodeArea:...}} do not work in the API.

		title - the title that is used as name in the GeoJSON FeatureCollection.

		options - optional, a JSON string or an object with overpassUrl (the Overpass API for this query) and flatProperties (tags and meta information directly in properties, with id as type/id)

- Trafikverket API - get data from Trafikverket API.

To use the API you must have a authentication key, which can be obtained by registration on [Trafikverkets öppna API](https://api.trafikinfo.trafikverket.se/) or [Trafiklab API](https://www.trafiklab.se/api)

		services - an array which holds one or more configurations of questions that is to be executed.

		name - a unique name for the service which is used to call on it from the front end.

		url - the url to the API.

		title - the title that is used as name in the GeoJSON FeatureCollection.

		query - a query that is accepted by the Trafikverket API in XML-format inclusive the authentication key.

		type - the object type of the response, currently only Siuation is implemented.
		
- Authorization with openID

An openID connect provider is required for this to work.

    	openidIssuer - url to openID well-known configuration

    	redirect_uri - url to where the response to the request should be sent, after the user signs in. Must be the same as in the openID provider.

    	http_timeout - timeout in milliseconds for communication with openIdIssuer.

    	client_id - from openID provider

    	client_secret - from openID provider

    	display_name - attribute from user-information displayed in the user menu (Origo with oidc-plugin).

    	user_info_source - where the user's claims are read from. 'userinfo_endpoint' (default) fetches them from the userinfo endpoint of the openID provider. 'id_token' reads them from the id token instead, which saves one call per login and works with providers without a userinfo endpoint, f.e. Microsoft Entra ID. display_name and username_claim then refer to claims in the id token. With 'id_token' an access token sent as Bearer is not sent to the provider but checked locally: it must be a JWT signed by the provider (keys from its jwks_uri), with the provider as issuer and bearer_audience as audience. 'openid' must be included in scope.

    	bearer_audience - the audience (aud) required in Bearer tokens when user_info_source is 'id_token', a string or a list. Default client_id. With Microsoft Entra ID, expose an API in the app registration, request its scope (f.e. 'openid api://xxxxx/access') and set accessTokenAcceptedVersion to 2 in the manifest, so that the access token has the same issuer as the discovery document.

    	callback_uri - enables login handled by the server itself: /origoserver/auth/login?returnTo=/path sends the user to the openID provider, which sends the user back to callback_uri, f.e. 'https://karta.xxx.se/origoserver/auth/callback'. The user is then kept in the session (see Session) and sent back to returnTo, a path on this server. Must be registered as a redirect uri in the openID provider. Requires session.

    	The settings below are used where login is limited to members of an AD group (report-issues, matomoDashboard, dialogkarta, lists and attachment). Members of nested groups count.

    	ad_url - url to the AD server, f.e. 'ldaps://ad.example.se'.

    	ad_base_dn - base DN for the lookups, f.e. 'dc=example,dc=se'.

    	ad_username - the AD account used for the lookups.

    	ad_password - the password for the AD account. Preferably set it with an environment variable.

    	ad_ca_file - the CA certificate for the AD server, if Node doesn't trust it. A relative path is from the server's root folder.

    	ad_cache_minutes - how long the members of a group are cached. Default 15.

    	ad_group - the AD group, or a list of groups, used where no group of its own is set. Optional.

    	username_claim - the claim in userinfo with the user's AD username (sAMAccountName). Default 'sub'.

- Session - the session cookie used by the login (auth) and attachment

		secret - the secret that signs the session cookie. Preferably set it with an environment variable.

		cookie - options for the cookie, f.e. { sameSite: 'lax' }. Default httpOnly, secure and sameSite 'none'. Secure is always on in production.

		store - keeps the sessions in PostgreSQL (connect-pg-simple), so they survive a restart and expired sessions are removed. Without store they are kept in memory (MemoryStore), which is only meant for development. Create the table with sql/session/schema.sql.

			db_host, db_port, db_database, db_username, db_password - the PostgreSQL database. Preferably set the password with an environment variable.

			db_schema - the schema with the table. Default 'public'.

			table - the name of the table. Default 'session'.

			create_table - true creates the table on start if it's missing (requires CREATE rights). Default false.

			prune_interval - how often, in seconds, expired sessions are removed. false turns it off. Default 900.

- NGP Detaljplan - get documents from detailed plans

Acts as a attachment server for files from Nationella geodataplattformen (NGP). First setup the Oauth2 keys in [Lantmäteriet APImanager](https://apimanager.lantmateriet.se/devportal/apis) and add GeodatakatalogSökning and GeodatakatalogNedladdning as subscribtions.

    	url_base - the base url to Lantmäteriet API, f.e. 'https://api.lantmateriet.se/' or 'https://api-ver.lantmateriet.se/'.

    	client_key - the client key used to get the token from Lantmäteriet API

    	client_secret - the client secret used to get the token from Lantmäteriet API

    	grant_type - the grant type used to get the token from Lantmäteriet API, f.e. 'client_credentials'.

    	scope - the scope used to get the token from Lantmäteriet API, f.e. 'am_application_scope default'.

    	query - A string with JSON to specify the query on which a detailed plan is searched for and specify where to inject identifier in the query between two $ characters, f.e. '{"feature.typ": {"eq": "detaljplan"}, "detaljplan.beteckning": {"eq": "$planid$"}, "detaljplan.status": {"in": ["laga kraft"]}}'.

- MapState - stores the map state for Origo's sharemap with storeMethod 'saveStateToServer', at /mapstate. POST /mapstate saves a map state and answers with its id, GET /mapstate/<id> returns it. Saving is open to everyone, so only map states with Origo's shape are accepted (routes/mapstateschema.js): layers, center, zoom, legend, feature, pin, map and controls.draw/controls.measure, plus keys that plugins add. Anything else gets 400. What is read back is always sent as JSON.

    	storagePath - the directory for the saved map states.

    	extraKeys - top-level keys that plugins add to the map state with addParamsToGetMapState. Default ['origofilteretuna'].

    	maxSize - the largest map state in bytes. Default 102400 (100 kB); the server's JSON parser also limits requests to 100 kB. A larger map state gets 413.

    	saveLimit - how often an IP address may save, { max, windowMinutes }. Default { max: 30, windowMinutes: 15 }. Above that the answer is 429. Opening map states isn't limited.

    	maxAgeDays - removes map states that haven't been opened in this many days, checked once a day. Opening a map state counts as new. Default 0 (never removed).

- Attachment - stores attachments for features in layers as files, at /origoserver/attachment/. Only enabled when attachment exists in config.js.

    	filepath - the directory for the files. They are stored as <filepath>/<layer>/<object>/<group>/<file name>.

    	maxFileSize - the largest file in bytes. Default 26214400 (25 MB). A larger file gets 413.

    	allowedExtensions - the file extensions (without dot) that may be uploaded. Other files get 415. Default jpg, jpeg, png, gif, webp, heic, bmp, tif, tiff, pdf, txt, csv, rtf, doc, docx, xls, xlsx, ppt, pptx, odt, ods, odp, msg, eml, dwg, dxf, zip.

    	require_login - true to require login for uploading and deleting attachments; reading is always open. Default false, for sites without AD. The user is taken from the session cookie set when the map logs in through /origoserver/auth (the OIDC plugin), so this requires that auth (with the AD account) and session are configured and that the map is on the same address as origoserver.

    	ad_group - the AD group, or a list of groups, whose members may upload and delete. Default auth.ad_group.

    	basic_auth - without AD: a username and password for uploading and deleting, used when require_login isn't true. f.e. { users: { redigerare: process.env.ATTACHMENT_PASSWORD }, realm: 'Bilagor' }. users maps usernames to passwords; set the passwords with environment variables. The server answers 401 with WWW-Authenticate: Basic, so the browser asks for the username and password the first time and then remembers them; Origo needs no changes. As with require_login, the map must be on the same address as origoserver, and allowed_origins applies. A user without a password can't log in. The limit per IP address (uploadLimit) still applies. Use only over https.

    	allowed_origins - with require_login: the addresses (Origin) that may upload and delete, e.g. ['https://karta.sundsvall.se']. The session cookie is sent with requests from other sites too, so other origins are refused. Default the same address as the server (Host or X-Forwarded-Host).

    	inlineExtensions - the file extensions that open in the browser. Everything else is sent as a download, and all files are sent with nosniff and a sandbox Content-Security-Policy. Default jpg, jpeg, png, gif, webp, bmp. Don't add svg or html, since they can run scripts.

    	layers - the layers that may have attachments, e.g. ['PARK_Tradinventering_punkt']. Uploading and deleting in other layers gets 404, so the service can't be used to store other files. Without layers the names in groups are used; with neither, every layer is allowed and a warning is logged at startup.

    	uploadLimit - without require_login: how many files an IP address may upload, { max, windowMinutes }. Default { max: 100, windowMinutes: 15 }. Above that the answer is 429.

- MatomoDashboard - serves the statistics page from [origo-matomo-plugin](https://gitlab.sundsvall.se/gis/origo-matomo-plugin) at /origoserver/matomo/

Build the page with `npm run build:dashboard` in origo-matomo-plugin and copy the contents of build/dashboard to the folder given in dir. The server forwards the page's requests to the Matomo Reporting API with the token below, so users don't need a token of their own. Only the API methods the page uses are forwarded. Create a Matomo user with view access only to the maps and use that user's token.

The statistics require login with OpenID Connect through /origoserver/auth, the same way as report-issues, and only users in ad_group get access. This requires that auth is configured with the AD account, and that auth.clients has an entry for the page, f.e. `matomoDashboard: 'https://internkarta.example.se/origoserver/matomo/'`.

		url - the url to Matomo, f.e. 'https://matomo.example.se/'.

		token - token_auth for a Matomo user with view access. Preferably set it with an environment variable, f.e. `token: process.env.MATOMO_TOKEN`.

		dir - the folder with the built page, relative to the server root. Default 'matomo-dashboard'.

		sites - optional array of site ids that may be shown, f.e. [5, 7]. Default all sites the token can read.

		siteId - optional site id that is shown first.

		eventLocale - the eventLocale used by origo-matomo-plugin in the maps, 'sv-SE' or 'en-US'. Default 'sv-SE'.

		title - the title of the page. Default 'Kartstatistik'.

		maps - optional list of the maps that can be chosen on the page when several maps share a site in Matomo, f.e. [{ title: 'Sundsvall', url: 'https://karta.sundsvall.se/sundsvall' }]. A map includes the pages whose address starts with url. Default the maps found among the page views of the last year.

		require_login - false turns off the login, f.e. for local development. Then anyone who can reach /origoserver/matomo/ can read the statistics. Default true.

		ad_group - the AD group, or a list of groups, whose members may read the statistics. Default auth.ad_group.

		auth_client - the name of the page in auth.clients. Default 'matomoDashboard'.

	Example:

		matomoDashboard: {
		  url: 'https://matomo.example.se/',
		  token: process.env.MATOMO_TOKEN,
		  dir: 'matomo-dashboard',
		  sites: [5, 7],
		  eventLocale: 'sv-SE',
		  title: 'Kartstatistik'
		}

- Dialogkarta - citizen dialogues for the Origo plugin Dialogkarta at /origoserver/api/v1/dialogs

Where the municipality has held citizen dialogues, what they were about and what they resulted in, with attachments such as reports or GeoJSON with the input from a map dialogue. The API is described by an OpenAPI 3.2 document served at /origoserver/api/v1/dialogs/openapi.json; the document also drives the routing and validates every request (handlers/dialogkarta/openapi.js), with a documentation page (Scalar) at /origoserver/api/v1/dialogs/docs. Tools that only read OpenAPI 3.0, such as WSO2 API Manager, can import /origoserver/api/v1/dialogs/openapi-3.0.json, a copy converted from the 3.2 document. Reading is open. Changes require login with OpenID Connect through /origoserver/auth, the same way as report-issues, by a user in ad_group or ad_user. A dialogue has an unpublish date (default five years after it was created); from that date it is only sent to users who may change dialogues, but it is kept for the archive. The plugin sends the access token when reading too, so editors see unpublished dialogues in the panel. This requires that auth is configured with the AD account for the group lookup. The map sends the user's access token with the plugin's headers option.

Create the tables with sql/dialogkarta/schema.sql. The SRID in the schema must be the same as srid below and the plugin's dataProjection. The CORS headers must allow X-Filename (used for attachments) if the map is on another origin.

		storage - 'pg' (default) or 'file'. 'file' keeps the dialogs in a JSON file and the attachments as files in data_dir, for local development.

		db_host, db_port, db_database, db_username, db_password - the PostgreSQL/PostGIS database, for storage 'pg'. Preferably set the password with an environment variable.

		db_schema - the schema with the tables. Default 'dialog'.

		srid - the SRID of the geometries. Default 3014.

		data_dir - the folder for storage 'file', relative to the server root. Default 'dialogkarta-data'.

		ad_group - the AD group whose members may change dialogues, or an array of groups where membership in any of them is enough, f.e. ['Planering-Dialog', 'Kultur-Dialog']. Members of nested groups count, so one group with the departments' groups as members also works. Default auth.ad_group, but only if ad_user isn't set either.

		ad_user - an AD username (sAMAccountName), or an array of usernames, that may change dialogues without being in ad_group, f.e. ['anna01', 'bosv02']. Can be combined with ad_group. If only ad_user is set, only those users may change dialogues.

		require_login - false turns off the login, f.e. for local development. Then anyone can change the dialogues. Default true.

		max_attachment_mb - the largest attachment in MB. Default 25.

		validate_responses - 'warn' logs responses that don't match the OpenAPI document, 'strict' answers 500 instead. Default false.

		docs - false turns off the documentation page at .../dialogs/docs. Default true.

	Example:

		dialogkarta: {
		  storage: 'pg',
		  db_host: 'db.example.se',
		  db_port: 5432,
		  db_database: 'gis',
		  db_username: 'dialogkarta',
		  db_password: process.env.DIALOGKARTA_DB_PASSWORD,
		  db_schema: 'dialog',
		  srid: 3014,
		  ad_group: 'Medborgardialog-redaktorer',
		  max_attachment_mb: 25,
		  validate_responses: 'warn'
		}

- Report issues - reports of errors in the map, at /origoserver/api/v1/report-issues

Reports from the map (PUT) are open and sent by e-mail to mail_to. Everything else (listing, status, priority, category and assigning a case officer) requires login with OpenID Connect through /origoserver/auth by a user in ad_group. The case officers are the members of ad_group, with name and e-mail from AD.

		db_host, db_port, db_database, db_username, db_password - the PostgreSQL database with intern."LANT_report_issues".

		ad_group - the AD group of the case officers. Default auth.ad_group.

		smtp_host, smtp_port - the mail server.

		mail_from, mail_to, msg_subject - sender, receiver and subject of the e-mail about a new report.

		notify_reporter - true sends a receipt to the reporter when the report is saved, if they gave a valid e-mail address. Reports are open to anyone, so the receipt only has fixed text and the case number, nothing the reporter wrote, and it is only sent when the case number looks like one (letters, digits and -_./, at most 40 characters, f.e. FA-20261014-K7QM2X). Default false.

		reporter_mail_subject - the subject of the receipt, followed by the case number. Default 'Tack för din anmälan'.

		notify_assignee - true sends an e-mail to the case officer when an issue is assigned to them, to their address (mail) in AD. Only sent when the assignee changes, not when the assignment is removed or saved again. If the user isn't in ad_group or has no address in AD, nothing is sent and it is logged. Default false.

		assignee_mail_subject - the subject of that e-mail, followed by the case number. Default 'Ärende tilldelat dig'.

		case_url - a link to the issue in that e-mail. {id} and {caseNumber} are replaced, f.e. 'https://internkarta.example.se/arenden/#/arende/{id}'. Optional.

- Lists - value lists, f.e. for searchList in Origo's editor, at /origoserver/api/v1/lists, managed on the page /origoserver/listor/

Instead of keeping the list of a searchList in the map configuration (`"list": [...]`), the map fetches it from the server with `config.url`, and the list is kept in PostgreSQL and changed on the page. The values are fetched every time the edit form opens, so changes show directly. Example for an attribute:

		{ "name": "art", "title": "Art: ", "type": "searchList",
		  "config": { "url": "https://karta.example.se/origoserver/api/v1/lists/tradinventering-art-punkt/values", "allowOnlyFromList": true, "minChars": 1 } }

The API is described by an OpenAPI 3.2 document served at /origoserver/api/v1/lists/openapi.json, with a documentation page (Scalar) at /origoserver/api/v1/lists/docs. As in dialogkarta, the document also drives the routing and validates every request (handlers/lists/openapi.js). Tools that only read OpenAPI 3.0, such as WSO2 API Manager, can import /origoserver/api/v1/lists/openapi-3.0.json, a copy converted from the 3.2 document.

GET .../lists/{id}/values is open and answers with the active values in searchList's format, `[{ "value": "…", "label": "…", "src": "…" }]`, where label and src are only sent when set. label is shown instead of the value when the searchList has useBackingValue. Inactive values stay in the list but are not sent to the maps. Values are not trimmed, since features may already be saved with spaces in the value; the page marks such values.

Everything else (the page, creating, changing and deleting lists) requires login with OpenID Connect through /origoserver/auth, the same way as report-issues, by a user in ad_group or ad_user. This requires that auth is configured with the AD account for the group lookup, and that auth.clients has an entry for the page, f.e. `lists: 'https://internkarta.example.se/origoserver/listor/'`. If two users change the same list at the same time, the second save is refused (409) instead of overwriting the first.

Create the tables with sql/lists/schema.sql. sql/lists/tradinventering.sql adds the art lists from the tree inventory map (tradinventering-art-punkt and tradinventering-art-yta). The CORS settings must allow the map's origin if it is on another site.

		db_host, db_port, db_database, db_username, db_password - the PostgreSQL database. Preferably set the password with an environment variable.

		db_schema - the schema with the tables. Default 'listor'.

		storage - 'memory' keeps the lists in memory instead, for local development. They are lost on restart. Default 'pg'.

		ad_group - the AD group, or an array of groups, whose members may change the lists. Default auth.ad_group, but only if ad_user isn't set either.

		ad_user - an AD username (sAMAccountName), or an array of usernames, that may change the lists without being in ad_group.

		auth_client - the name of the page in auth.clients. Default 'lists'.

		title - the title of the page. Default 'Värdelistor'.

		require_login - false turns off the login, f.e. for local development. Then anyone can change the lists. Default true.

		validate_responses - 'warn' logs responses that don't match the OpenAPI document, 'strict' answers 500 instead. Default false.

		docs - false turns off the documentation page at .../lists/docs. Default true.

		values_only - true turns on only GET .../lists/{id}/values, f.e. on a server reached from outside while the lists are changed on an internal one. The other operations answer 404, the OpenAPI documents only describe the values, and the page /origoserver/listor/ isn't served. No login or AD settings are needed; the database user only needs to read the tables. Default false.

	Example:

		lists: {
		  db_host: 'postgis',
		  db_port: 5432,
		  db_database: 'gis',
		  db_username: 'origoserver',
		  db_password: process.env.LISTS_DB_PASSWORD,
		  db_schema: 'listor',
		  ad_group: 'Kartredaktorer'
		}

- Precheck - checks whether a point is within the area for a service, at /origoserver/api/v1/precheck?northing=&easting=&category=DISTRICT_HEATING&srid=

Reads the area (GeoJSON polygons in EPSG:3006) from the file in the environment variable PRECHECK_AREA_FILE, default fjv_buffer20.json in the server root. The file holds sensitive information and is not in the repo or the image; mount it into the container, f.e. a folder at /precheck and PRECHECK_AREA_FILE=/precheck/fjv_buffer20.json. Without a readable file the precheck answers 503. The file is read on every request, so it can be replaced without a restart.

- Zoning - checks whether an estate is within a detailed plan, at /origoserver/api/v1/zoning?estate=

Asks the FME workspace KollaDetaljplan.fmw. Not set in config.js but with the environment variable FME_ZONING_TOKEN, the token for the workspace. Without it the check is turned off and answers 503 without calling FME.
