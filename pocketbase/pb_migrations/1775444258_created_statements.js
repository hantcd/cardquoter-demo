/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const collection = new Collection({
    "id": "ml4zompq73sjf4d",
    "created": "2026-04-06 02:57:38.323Z",
    "updated": "2026-04-06 02:57:38.323Z",
    "name": "statements",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false,
        "id": "0pwplyzw",
        "name": "consultant_id",
        "type": "relation",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "collectionId": "_pb_users_auth_",
          "cascadeDelete": false,
          "minSelect": null,
          "maxSelect": 1,
          "displayFields": []
        }
      },
      {
        "system": false,
        "id": "9q4hmeaf",
        "name": "file_name",
        "type": "text",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "min": null,
          "max": null,
          "pattern": ""
        }
      },
      {
        "system": false,
        "id": "cp4h0irv",
        "name": "file_type",
        "type": "text",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "min": null,
          "max": null,
          "pattern": ""
        }
      },
      {
        "system": false,
        "id": "jcmkq4ub",
        "name": "status",
        "type": "text",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "min": null,
          "max": null,
          "pattern": ""
        }
      },
      {
        "system": false,
        "id": "ykojdoal",
        "name": "fee_items",
        "type": "json",
        "required": false,
        "presentable": false,
        "unique": false,
        "options": {
          "maxSize": 2000000
        }
      },
      {
        "system": false,
        "id": "fwbyusqe",
        "name": "redaction_audit",
        "type": "json",
        "required": false,
        "presentable": false,
        "unique": false,
        "options": {
          "maxSize": 2000000
        }
      },
      {
        "system": false,
        "id": "ezqv4yav",
        "name": "expires_at",
        "type": "date",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "min": "",
          "max": ""
        }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\" && consultant_id = @request.auth.id",
    "viewRule": "@request.auth.id != \"\" && consultant_id = @request.auth.id",
    "createRule": "@request.auth.id != \"\" && consultant_id = @request.auth.id",
    "updateRule": "@request.auth.id != \"\" && consultant_id = @request.auth.id",
    "deleteRule": "@request.auth.id != \"\" && consultant_id = @request.auth.id",
    "options": {}
  });

  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("ml4zompq73sjf4d");

  return dao.deleteCollection(collection);
})
