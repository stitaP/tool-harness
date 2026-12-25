// US0273: WSDL 1.1 import parser
// Converts WSDL 1.1 XML to normalized API model
// NO REUSE: measure-engine.mjs is a DAX expression engine for semantic data models, not a WSDL parser

import { createApiModel, addOperation, addType } from '../api-model.mjs';
import { XMLParser } from 'fast-xml-parser';

/**
 * Parse a WSDL 1.1 XML string into a normalized API model.
 * @param {string} xmlString - The WSDL XML content
 * @returns {Object} ApiModel with style 'soap', operations, types, and warnings
 */
export function parseWSDL(xmlString) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    allowBooleanAttributes: true,
  });

  const parsed = parser.parse(xmlString);
  const warnings = [];

  // Create the base API model
  const defs = parsed.definitions || {};
  const model = createApiModel('soap', {
    title: defs['@name'] || defs.name || 'WSDL Service',
    description: defs.documentation || '',
  });

  // Extract servers from soap:address
  const services = defs.service || {};
  const serviceList = Array.isArray(services) ? services : [services];
  
  for (const service of serviceList) {
    const ports = service.port || [];
    const portList = Array.isArray(ports) ? ports : [ports];
    
    for (const port of portList) {
      const address = port['soap:address'] || port.address;
      if (address?.location) {
        model.servers = model.servers || [];
        model.servers.push({
          url: address.location,
          description: port.name || port['@name'] || 'Service endpoint',
        });
      }
    }
  }

  // Extract types (XSD simple/complex elements)
  const types = defs.types || {};
  const schemas = types['xsd:schema'] || types.schema || [];
  const schemaList = Array.isArray(schemas) ? schemas : [schemas];
  
  const typeMap = new Map();
  
  for (const schema of schemaList) {
    const elements = schema['xsd:element'] || schema.element || [];
    const elementList = Array.isArray(elements) ? elements : [elements];
    
    for (const element of elementList) {
      const name = element.name || element['@name'];
      if (!name) continue;
      
      const jsonSchema = xsdElementToJsonSchema(element);
      typeMap.set(name, {
        name,
        kind: 'schema',
        schema: jsonSchema,
      });
    }
  }

  // Add types to model
  for (const type of typeMap.values()) {
    model.types = addType(model, type).types;
  }

  // Extract messages
  const messages = defs.message || [];
  const messageList = Array.isArray(messages) ? messages : [messages];
  
  const messageMap = new Map();
  for (const message of messageList) {
    const msgName = message.name || message['@name'];
    if (!msgName) continue;
    
    const parts = message.part || [];
    const partList = Array.isArray(parts) ? parts : [parts];
    
    // Store with full name (including namespace prefix) for lookup
    messageMap.set(msgName, {
      name: msgName,
      parts: partList.map(p => {
        const partObj = typeof p === 'object' ? p : {};
        return {
          name: partObj.name || partObj['@name'],
          element: partObj.element,
        };
      }),
    });
  }

  // Extract portTypes
  const portTypes = defs.portType || {};
  const portTypeList = Array.isArray(portTypes) ? portTypes : [portTypes];
  
  // Build a map of binding operations
  const bindings = defs.binding || {};
  const bindingList = Array.isArray(bindings) ? bindings : [bindings];
  const bindingOpMap = new Map();
  
  for (const b of bindingList) {
    const bOps = b.operation || [];
    const bOpList = Array.isArray(bOps) ? bOps : [bOps];
    for (const bOp of bOpList) {
      const opName = bOp.name || bOp['@name'];
      if (opName) {
        const soapOp = bOp['soap:operation'] || bOp.operation;
        bindingOpMap.set(opName, soapOp?.soapAction || soapOp?.['@soapAction'] || '');
      }
    }
  }
  
  for (const portType of portTypeList) {
    const operations = portType.operation || [];
    const opList = Array.isArray(operations) ? operations : [operations];
    
    for (const operation of opList) {
      const opName = operation.name || operation['@name'];
      if (!opName) continue;
      
      // Find input and output messages
      const input = operation.input || {};
      const output = operation.output || {};
      
      const inputMsg = input.message;
      const outputMsg = output.message;
      
      // Get SOAP action from binding
      const soapAction = bindingOpMap.get(opName) || '';
      
      // Build request/response schemas from message parts
      const requestSchema = buildRequestSchema(inputMsg, messageMap, typeMap);
      const responseSchema = buildResponseSchema(outputMsg, messageMap, typeMap);
      
      // Create operation
      const operationObj = {
        id: opName.toLowerCase(),
        method: 'POST',
        path: `/${opName}`,
        summary: opName,
        description: opName,
        parameters: [],
        requestBody: {
          content: {
            'application/soap+xml': {
              schema: requestSchema,
            },
          },
        },
        responses: [
          {
            statusCode: 200,
            description: 'Success',
            content: {
              'application/soap+xml': {
                schema: responseSchema,
              },
            },
          },
        ],
        'x-soap-action': soapAction,
      };
      
      model.operations = addOperation(model, operationObj).operations;
    }
  }

  // Check for SOAP 1.2 bindings (not supported)
  if (defs.binding) {
    const bindingsToCheck = Array.isArray(defs.binding) ? defs.binding : [defs.binding];
    
    for (const b of bindingsToCheck) {
      const soapBinding = b['soap:binding'] || b.binding;
      if (soapBinding?.transport?.includes('soap12')) {
        warnings.push('SOAP 1.2 binding detected - only SOAP 1.1 is supported');
      }
    }
  }

  // Check for missing bindings
  const portTypesToCheck = Array.isArray(defs.portType) ? defs.portType : [defs.portType || {}];
  const bindingNames = new Set();
  
  const bindingsToCheck = Array.isArray(defs.binding) ? defs.binding : [defs.binding || {}];
  for (const b of bindingsToCheck) {
    const bindingName = b.name || b['@name'];
    if (bindingName) {
      bindingNames.add(bindingName);
    }
  }
  
  for (const pt of portTypesToCheck) {
    const ptName = pt.name || pt['@name'];
    if (ptName && !bindingNames.has(ptName)) {
      warnings.push(`Missing binding for portType: ${ptName}`);
    }
  }

  model.warnings = warnings;
  return model;
}

/**
 * Convert an XSD element to JSON Schema.
 * @param {Object} element - The XSD element
 * @returns {Object} JSON Schema
 */
function xsdElementToJsonSchema(element) {
  const type = element.type || element['@type'];
  const name = element.name || element['@name'];
  const complexType = element['xsd:complexType'] || element.complexType;
  const simpleType = element['xsd:simpleType'] || element.simpleType;
  
  if (simpleType) {
    return xsdSimpleTypeToJsonSchema(simpleType);
  }
  
  if (complexType) {
    const sequence = complexType['xsd:sequence'] || complexType.sequence;
    const elements = sequence?.['xsd:element'] || sequence?.element || [];
    const elementList = Array.isArray(elements) ? elements : [elements];
    
    const properties = {};
    const required = [];
    
    for (const child of elementList) {
      const childName = child.name || child['@name'];
      if (childName) {
        properties[childName] = xsdElementToJsonSchema(child);
        if (child.minOccurs !== '0') {
          required.push(childName);
        }
      }
    }
    
    return {
      type: 'object',
      properties,
      required: required.length > 0 ? required : undefined,
    };
  }
  
  // Simple type reference
  if (type) {
    return { type: xsdTypeToJs(type) };
  }
  
  return { type: 'object' };
}

/**
 * Convert XSD simple type to JSON Schema.
 * @param {Object} simpleType - The XSD simple type
 * @returns {Object} JSON Schema
 */
function xsdSimpleTypeToJsonSchema(simpleType) {
  const restriction = simpleType['xsd:restriction'] || simpleType.restriction;
  if (restriction) {
    const base = restriction.base || restriction['@base'];
    return { type: xsdTypeToJs(base) };
  }
  return { type: 'string' };
}

/**
 * Convert XSD type to JSON type.
 * @param {string} xsdType - XSD type string
 * @returns {string} JSON Schema type
 */
function xsdTypeToJs(xsdType) {
  const baseType = xsdType.split(':').pop();
  
  const typeMap = {
    'int': 'integer',
    'integer': 'integer',
    'float': 'number',
    'double': 'number',
    'decimal': 'number',
    'string': 'string',
    'boolean': 'boolean',
    'date': 'string',
    'dateTime': 'string',
  };
  
  return typeMap[baseType] || 'string';
}

/**
 * Build request schema from input message.
 * @param {string} msgName - Message name
 * @param {Map} messageMap - Map of message names to message info
 * @param {Map} typeMap - Map of type names to type definitions
 * @returns {Object} JSON Schema for request
 */
function buildRequestSchema(msgName, messageMap, typeMap) {
  if (!msgName) {
    return { type: 'object' };
  }
  
  // Strip namespace prefix if present (e.g., "tns:AddMessage" -> "AddMessage")
  const lookupName = msgName.split(':').pop();
  
  if (!messageMap.has(lookupName)) {
    return { type: 'object' };
  }
  
  const msg = messageMap.get(lookupName);
  const parts = msg.parts || [];
  
  const properties = {};
  const required = [];
  
  for (const part of parts) {
    const elementName = part.element?.split(':').pop() || part.element;
    if (elementName && typeMap.has(elementName)) {
      properties[part.name] = typeMap.get(elementName).schema;
      required.push(part.name);
    }
  }
  
  return {
    type: 'object',
    properties,
    required: required.length > 0 ? required : undefined,
  };
}

/**
 * Build response schema from output message.
 * @param {string} msgName - Message name
 * @param {Map} messageMap - Map of message names to message info
 * @param {Map} typeMap - Map of type names to type definitions
 * @returns {Object} JSON Schema for response
 */
function buildResponseSchema(msgName, messageMap, typeMap) {
  if (!msgName) {
    return { type: 'object' };
  }
  
  // Strip namespace prefix if present (e.g., "tns:AddResponseMessage" -> "AddResponseMessage")
  const lookupName = msgName.split(':').pop();
  
  if (!messageMap.has(lookupName)) {
    return { type: 'object' };
  }
  
  const msg = messageMap.get(lookupName);
  const parts = msg.parts || [];
  
  const properties = {};
  const required = [];
  
  for (const part of parts) {
    const elementName = part.element?.split(':').pop() || part.element;
    if (elementName && typeMap.has(elementName)) {
      properties[part.name] = typeMap.get(elementName).schema;
      required.push(part.name);
    }
  }
  
  return {
    type: 'object',
    properties,
    required: required.length > 0 ? required : undefined,
  };
}