/// <reference path="../pb_data/types.d.ts" />
migrate((db) => {
  const dao = new Dao(db)
  const collection = dao.findCollectionByNameOrId("ml4zompq73sjf4d")

  // add
  collection.schema.addField(new SchemaField({
    "system": false,
    "id": "07nn0vx3",
    "name": "acquirer",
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
  const collection = dao.findCollectionByNameOrId("ml4zompq73sjf4d")

  // remove
  collection.schema.removeField("07nn0vx3")

  return dao.saveCollection(collection)
})
