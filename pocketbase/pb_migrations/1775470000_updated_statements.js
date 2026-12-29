/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("ml4zompq73sjf4d")

  // add
  collection.schema.addField(new SchemaField({
    "system": false,
    "id": "pr0gr3ss01",
    "name": "progress",
    "type": "text",
    "required": false,
    "presentable": false,
    "unique": false,
    "options": {
      "min": null,
      "max": 200,
      "pattern": ""
    }
  }))

  return dao.saveCollection(collection)
}, (db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("ml4zompq73sjf4d")

  // remove
  collection.schema.removeField("pr0gr3ss01")

  return dao.saveCollection(collection)
})
