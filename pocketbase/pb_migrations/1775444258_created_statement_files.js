/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const collection = new Collection({
    "id": "nm9rqyaiu71c2it",
    "created": "2026-04-06 02:57:38.452Z",
    "updated": "2026-04-06 02:57:38.452Z",
    "name": "statement_files",
    "type": "base",
    "system": false,
    "schema": [
      {
        "system": false,
        "id": "lq1doj6d",
        "name": "statement_id",
        "type": "relation",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "collectionId": "ml4zompq73sjf4d",
          "cascadeDelete": true,
          "minSelect": null,
          "maxSelect": 1,
          "displayFields": []
        }
      },
      {
        "system": false,
        "id": "ad1o9vor",
        "name": "file",
        "type": "file",
        "required": true,
        "presentable": false,
        "unique": false,
        "options": {
          "mimeTypes": [
            "application/pdf",
            "image/jpeg",
            "image/png"
          ],
          "thumbs": [],
          "maxSelect": 1,
          "maxSize": 20971520,
          "protected": false
        }
      }
    ],
    "indexes": [],
    "listRule": "@request.auth.id != \"\"",
    "viewRule": "@request.auth.id != \"\"",
    "createRule": "@request.auth.id != \"\"",
    "updateRule": "@request.auth.id != \"\"",
    "deleteRule": "@request.auth.id != \"\"",
    "options": {}
  });

  return Dao(db).saveCollection(collection);
}, (db) => {
  const dao = new Dao(db);
  const collection = dao.findCollectionByNameOrId("nm9rqyaiu71c2it");

  return dao.deleteCollection(collection);
})
