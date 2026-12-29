/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("nm9rqyaiu71c2it")

  // remove
  collection.schema.removeField("ad1o9vor")

  // add
  collection.schema.addField(new SchemaField({
    "system": false,
    "id": "ll8oizr0",
    "name": "file_path",
    "type": "text",
    "required": false,
    "presentable": false,
    "unique": false,
    "options": {
      "min": null,
      "max": null,
      "pattern": ""
    }
  }))

  return dao.saveCollection(collection)
}, (db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("nm9rqyaiu71c2it")

  // add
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

  // remove
  collection.schema.removeField("ll8oizr0")

  return dao.saveCollection(collection)
})
