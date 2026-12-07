const fs = require("fs");
const path = require("path");
const { v4: uuidV4, validate: uuidValidate, version: uuidVersion } = require('uuid');
const origoConfig = require('../conf/config');
const express = require('express');
const mapstateRouter = express.Router();

mapstateRouter.use(function (req, res, next) {

  // Website you wish to allow to connect
  if (!res.header('Access-Control-Allow-Origin')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }

  // Request methods you wish to allow
  if (!res.header('Access-Control-Allow-Methods')) {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, PATCH, DELETE');
  }

  // Request headers you wish to allow
  if (!res.header('Access-Control-Allow-Headers')) {
    res.setHeader('Access-Control-Allow-Headers', 'X-Requested-With,content-type');
  }

  // Set to true if you need the website to include cookies in the requests sent
  // to the API (e.g. in case you use sessions)
  if (!res.header('Access-Control-Allow-Credentials')) {
    res.setHeader('Access-Control-Allow-Credentials', true);
  }

    // Pass to next layer of middleware
    next();
});

/* GET start page. */
mapstateRouter.get('/', function (req, res) {
    res.render('index');
});

mapstateRouter.post('/', function (req, res) {
    //TODO CLean data!!!
    const mapstateId = uuidV4();

    fs.writeFile(getFileName(mapstateId), JSON.stringify(req.body), function (err) {
        if (err) {
            console.log(err.message);
            res.status(500).send('Could not save mapstate');
        } else {
            console.log('mapstate file : ' + mapstateId + ' was written successfully.');
            res.json({ "mapStateId": mapstateId });
        }
    });
});

// Only accept UUIDv4 ids, prevents path traversal and log injection
function requireValidId(req, res, next) {
    const mapstateId = req.params["mapstateId"];
    if (!uuidValidate(mapstateId) || uuidVersion(mapstateId) !== 4) {
        return res.status(400).send('Invalid mapstateId');
    }
    return next();
}

// Reads the saved mapstate. Errors are sent to callback, never thrown: a throw in an fs callback
// is not caught by Express and stops the whole server.
function readMapstate(mapstateId, callback) {
    fs.readFile(getFileName(mapstateId), function (err, data) {
        if (err) return callback(err);
        try {
            return callback(null, JSON.parse(data));
        } catch (e) {
            return callback(e);
        }
    });
}

// Anyone can save a mapstate with any content, so what is read back is always sent as JSON with
// nosniff, never as text/html: otherwise a saved string could run as a script on this origin.
function sendJson(res, value) {
    res.set('X-Content-Type-Options', 'nosniff').type('json').send(JSON.stringify(value));
}

function sendReadError(res, mapstateId, err) {
    if (err.code === 'ENOENT') return res.status(404).send('Mapstate not found');
    console.log('mapstate ' + mapstateId + ': ' + err.message);
    return res.status(500).send('Could not read mapstate');
}

mapstateRouter.get('/drawGeojson/:mapstateId', requireValidId, function (req, res) {
    const mapstateId = req.params["mapstateId"];
    readMapstate(mapstateId, function (err, json) {
        if (err) return sendReadError(res, mapstateId, err);
        console.log('mapstate file : ' + mapstateId + ' was read successfully.');
        // A mapstate without drawn features has none.
        return sendJson(res, json?.controls?.draw?.features ?? []);
    });
});

mapstateRouter.get('/:mapstateId', requireValidId, function (req, res) {
    const mapstateId = req.params["mapstateId"];
    readMapstate(mapstateId, function (err, json) {
        if (err) return sendReadError(res, mapstateId, err);
        console.log('mapstate file : ' + mapstateId + ' was read successfully.');
        return sendJson(res, json);
    });
});

function getFileName (mapstateId) {
    if (typeof mapstateId == "undefined") {
        throw new Error("mapstateId is not defined");
    }
    if (!origoConfig) {
        throw new Error("No configuration found for server");
    }
    if (!origoConfig.mapState || !origoConfig.mapState.storagePath || origoConfig.mapState.storagePath.length == 0) {
        throw new Error("No path for storing mapState found in configuration");
    }
    const storageDir = path.resolve(origoConfig.mapState.storagePath);
    if (!fs.existsSync(storageDir)) {
        fs.mkdirSync(storageDir);
    }
    const fileName = path.resolve(storageDir, "mapstate-" + mapstateId + ".json");
    if (!fileName.startsWith(storageDir + path.sep)) {
        throw new Error("Invalid mapstateId");
    }
    return fileName;
}

module.exports = mapstateRouter;
