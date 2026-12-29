/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("nm9rqyaiu71c2it")

  // update
  collection.schema.addField(new SchemaField({
    "system": false,
    "id": "ad1o9vor",
    "name": "file_path",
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
  }))

  return dao.saveCollection(collection)
}, (db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("nm9rqyaiu71c2it")

  // update
  collection.schema.addField(new SchemaField({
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
  }))

  return dao.saveCollection(collection)
})
