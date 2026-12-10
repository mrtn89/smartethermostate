# NGSI-LD Context Hoster

This repository contains the context files for NGSI-LD data. It also contains everything needed to host the files in a Kubernetes cluster.

See following sections for more information:
- [How to deploy](#how-to-deploy)
- [How to add context and datamodels](#how-to-add-context-and-datamodels)

## How to deploy

To deploy an NGINX server with the context files, do the steps below. Note, that this deployment uses [Keel](https://keel.sh/) annotations to automatically update the deployment when a new image is pushed to the GitLab registry.

Add the following to your platform inventory under the tenants, adjust image as needed. You will need valid GitLab credentials in the inventory as well. The access token should have read access to the repository. (Tip: Use deploy token)

```yaml
            context_hoster:
              enable: true
              image_project: "registry.gitlab.com/urban-dataspace-platform/utils/ngsi-ld-context-hoster"
              image_tag: "main"
              git_user: ""
              git_token: ""
```

Then run the playbook.

```bash
ansible-playbook -i inventory.yaml deployment/playbook.yaml
```

## How to add context and datamodels

This section describes how to use and set context when working with NGSI-LD data. It will describe the structure in which the context files and data models are stored, and scenarios for when to use existing context files or create new custom context files.


### Structure of Context Files

The structure is as follows:
```bash
├── context
    ├── custom-fields.jsonld
    ├── main-context.jsonld
    ├── ngsi-ld-core-context.jsonld
    ├── smartdatamodels-common-schema.jsonld
    ├── smartdatamodels-fields.jsonld
├── customContext
    ├── building-context.jsonld
    ├── buidling-fields.jsonld
├── dataModels
    ├── Environment
        ├── AirQualityObserved.json
    ├── ParksAndGardens
        ├── GreenspaceRecord.json
├── customDataModels
    ├── Building
        ├── building.json
    ├── Energy
        ├── WaermemengeObserved.json
    ├── ParksAndGardens
        ├── Tree.json
        ├── TreeStatus.json
        ├── TreeType.json
```

The `context` folder contains the main context files that are used by the NGSI-LD broker. These are all existing context files which are typically used for NGSI-LD. These include the official [NGSI-LD Core Context](https://uri.etsi.org/ngsi-ld/v1/) and context for [Smart Data Models](https://smartdatamodels.org/). 

The `customContext` folder contains custom context files that are created by the user. These are used to create contexts not fitting the existing context files.

The `customDataModels` folder contains custom data models that are not found in the [Smart Data Models](https://smartdatamodels.org/). It contains the schemas for the data models. Every data model will be placed under a category like `Environment`, `ParksAndGardens`, etc. Here mostly using categories from the [Smart Data Models](https://smartdatamodels.org/).

The `dataModels` folder contains data models that are found in the [Smart Data Models](https://smartdatamodels.org/). It contains the schemas for the data models. Every data model will be placed under a category like `Environment`, `ParksAndGardens`, etc.


### Scenarios

#### When to use existing context files

- When the data model is already defined in the [Smart Data Models](https://smartdatamodels.org/).
- When the data model uses the same fields as the existing context files or adds new ones.
- When the data model is a combination of existing data models.
- When the data model is a subset of an existing data model.

If yes, go to [How to Use Existing Context](#how-to-use-existing-context-files).

#### When to create custom context files

- When the data model contains fields that are equal to the existing context files but have different meanings.
- When the data model is the same type of an existing data model but has different meaning or purpose.

If yes, go to [How to Create Custom Context](#how-to-create-custom-context-files).


## How to Use Existing Context Files

1. Check if the data model is in the file `main-context.jsonld`.
    - If yes, check if the field uses a URL with domain `<DOMAIN>`.
      - If yes, do nothing.
      - If no, go to [Smart Data Models GitHub](https://github.com/smart-data-models) and find the data model. Copy schema.json and add to /dataModels/{{ Category }}/{{DataModelName}}.json. Where `{{ Category }}` is the category of the data model and `{{ DataModelName }}` is the name of the data model in the format like AirQualityObserved.
   - If no, add the data model to /customDataModels/{{ Category }}/{{DataModelName}}.json. Where `{{ Category }}` is the category of the data model and `{{ DataModelName }}` is the name of the data model in the format like AirQualityObserved. Try to use the same category as in the [Smart Data Models](https://smartdatamodels.org/). Define the schema in the file like seen in other files.

2. Check if all fields in the data model can be found in `main-context.jsonld`.
   - If yes, make sure all fields uses an URL with domain `<DOMAIN>`. Change the URL if not, else do nothing.
   - If no, the field is most likely a custom field. Add the field to `main-context.jsonld` (please alphabetically ordered) and add the field to `custom-fields.jsonld`. Make sure the field in `main-context.jsonld` points to the fields in `custom-fields.jsonld`. (See the field `return_temperature` in `main-context.jsonld` and `custom-fields.jsonld` for an example).

3. Now you can use `https://<DOMAIN>/main-context.jsonld` as the context for the data model: 
    ```bash
    "@context": ["https://<DOMAIN>/main-context.jsonld"]
    ```

## How to Create Custom Context Files  

1. To the folder `customContext`, add a new file with the name of the data model in the format like `{{ DataModelName }}-context.jsonld` and a file with the name of the data model in the format like `{{ DataModelName }}-fields.jsonld`. Where `{{ DataModelName }}` is the name of the data model. Using the same format as the `main-context.jsonld` and `custom-fields.jsonld`, add the data model and its fields to the files. If fields exist in the data model, which are already defined in the `main-context.jsonld`, use the same URL as in the `main-context.jsonld`. 

2. Add the data model to /customDataModels/{{ Category }}/{{DataModelName}}.json. Where `{{ Category }}` is the category of the data model and `{{ DataModelName }}` is the name of the data model in the format like AirQualityObserved. Try to use the same category as in the [Smart Data Models](https://smartdatamodels.org/). Define the schema in the file like seen in other files.

3. Now you can use `https://<DOMAIN>/customContext/{{ DataModelName }}-context.jsonld` as the context for the data model. Also add the `ngsi-ld-core-context.jsonld` to the context for the data model. : 
    ```bash
    "@context": ["https://<DOMAIN>/customContext/{{ DataModelName }}-context.jsonld"]
    ```

## Important Notes

- Data models are always capitalized, while context fields are always in all lowercase.