/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const collection = new Collection({
    "id": "xainug8wfheeokb",
    "created": "2026-04-06 02:57:38.363Z",
    "updated": "2026-04-06 02:57:38.363Z",
    "name": "rate_cards",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false,
        "id": "60r87ivt",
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
        "id": "wjkprioz",
        "name": "name",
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
        "id": "pielhaq1",
        "name": "rates",
        "type": "json",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "maxSize": 2000000
        }
      },
      {
        "system": false,
        "id": "jgtykxgu",
        "name": "guardrails",
        "type": "json",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "maxSize": 2000000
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
  const collection = dao.findCollectionByNameOrId("xainug8wfheeokb");

  return dao.deleteCollection(collection);
})
