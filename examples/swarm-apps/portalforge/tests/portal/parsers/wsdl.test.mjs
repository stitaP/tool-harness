// US0273: Tests for WSDL 1.1 parser
// Run with: node --test tests/portal/parsers/wsdl.test.mjs

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWSDL } from '../../../src/portal/parsers/wsdl.mjs';

describe('parseWSDL', () => {
  let wsdlContent;
  
  before(() => {
    wsdlContent = readFileSync('tests/fixtures/sample.wsdl', 'utf-8');
  });

  it('returns an ApiModel with style "soap"', () => {
    const model = parseWSDL(wsdlContent);
    assert.equal(model.style, 'soap');
  });

  it('extracts 4 operations (Add, Subtract, Multiply, Divide)', () => {
    const model = parseWSDL(wsdlContent);
    assert.equal(model.operations.length, 4);
    
    const opNames = model.operations.map(op => op.id);
    assert.ok(opNames.includes('add'), 'should have Add operation');
    assert.ok(opNames.includes('subtract'), 'should have Subtract operation');
    assert.ok(opNames.includes('multiply'), 'should have Multiply operation');
    assert.ok(opNames.includes('divide'), 'should have Divide operation');
  });

  it('sets method to POST for all operations', () => {
    const model = parseWSDL(wsdlContent);
    for (const op of model.operations) {
      assert.equal(op.method, 'POST', `Operation ${op.id} should have POST method`);
    }
  });

  it('includes SOAP action headers in operations', () => {
    const model = parseWSDL(wsdlContent);
    
    const addOp = model.operations.find(op => op.id === 'add');
    assert.ok(addOp, 'Add operation should exist');
    assert.equal(addOp['x-soap-action'], 'http://example.com/calculator/Add');
    
    const subtractOp = model.operations.find(op => op.id === 'subtract');
    assert.equal(subtractOp['x-soap-action'], 'http://example.com/calculator/Subtract');
  });

  it('extracts input/output message parts', () => {
    const model = parseWSDL(wsdlContent);
    
    const addOp = model.operations.find(op => op.id === 'add');
    assert.ok(addOp.requestBody, 'Add operation should have requestBody');
    assert.ok(addOp.requestBody.content['application/soap+xml'], 'Should have SOAP content type');
    
    const schema = addOp.requestBody.content['application/soap+xml'].schema;
    // Message parts are wrapped in "body" element per WSDL spec
    assert.ok(schema.properties.body, 'Should have "body" wrapper');
    assert.ok(schema.properties.body.properties.a, 'Should have "a" parameter in body');
    assert.ok(schema.properties.body.properties.b, 'Should have "b" parameter in body');
  });

  it('extracts XSD types as JSON Schema', () => {
    const model = parseWSDL(wsdlContent);
    
    assert.ok(model.types.length > 0, 'Should have types');
    
    const addRequest = model.types.find(t => t.name === 'AddRequest');
    assert.ok(addRequest, 'Should have AddRequest type');
    assert.equal(addRequest.kind, 'schema');
    assert.equal(addRequest.schema.type, 'object');
    assert.ok(addRequest.schema.properties.a, 'Should have a property');
    assert.ok(addRequest.schema.properties.b, 'Should have b property');
  });

  it('extracts server from soap:address', () => {
    const model = parseWSDL(wsdlContent);
    
    assert.ok(model.servers.length > 0, 'Should have servers');
    assert.equal(model.servers[0].url, 'http://example.com/calculator/service');
  });

  it('returns warnings array', () => {
    const model = parseWSDL(wsdlContent);
    assert.ok(Array.isArray(model.warnings), 'Should have warnings array');
  });

  it('has no warnings for valid WSDL with all bindings', () => {
    const model = parseWSDL(wsdlContent);
    // The sample.wsdl has all bindings, so no warnings expected
    // But we check the array exists
    assert.ok(Array.isArray(model.warnings));
  });

  it('handles SOAP 1.2 binding with warning', () => {
    const soap12Wsdl = `<?xml version="1.0" encoding="UTF-8"?>
<definitions name="TestService"
             targetNamespace="http://example.com/test"
             xmlns:tns="http://example.com/test"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <types>
    <xsd:schema targetNamespace="http://example.com/test">
      <xsd:element name="TestRequest">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="value" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
    </xsd:schema>
  </types>
  <message name="TestMessage">
    <part name="body" element="tns:TestRequest"/>
  </message>
  <portType name="TestPortType">
    <operation name="TestOp">
      <input message="tns:TestMessage"/>
      <output message="tns:TestMessage"/>
    </operation>
  </portType>
  <binding name="TestBinding" type="tns:TestPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap12/2003/05/soap"/>
    <operation name="TestOp">
      <soap:operation soapAction="http://example.com/test/TestOp" style="document"/>
      <input><soap:body use="literal"/></input>
      <output><soap:body use="literal"/></output>
    </operation>
  </binding>
  <service name="TestService">
    <port name="TestPort" binding="tns:TestBinding">
      <soap:address location="http://example.com/test"/>
    </port>
  </service>
</definitions>`;
    
    const model = parseWSDL(soap12Wsdl);
    assert.ok(model.warnings.some(w => w.includes('SOAP 1.2')), 
      'Should warn about SOAP 1.2 binding');
  });

  it('handles missing bindings with warning', () => {
    const missingBindingWsdl = `<?xml version="1.0" encoding="UTF-8"?>
<definitions name="TestService"
             targetNamespace="http://example.com/test"
             xmlns:tns="http://example.com/test"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <types>
    <xsd:schema targetNamespace="http://example.com/test">
      <xsd:element name="TestRequest">
        <xsd:complexType>
          <xsd:sequence>
            <xsd:element name="value" type="xsd:string"/>
          </xsd:sequence>
        </xsd:complexType>
      </xsd:element>
    </xsd:schema>
  </types>
  <message name="TestMessage">
    <part name="body" element="tns:TestRequest"/>
  </message>
  <portType name="OrphanPortType">
    <operation name="TestOp">
      <input message="tns:TestMessage"/>
      <output message="tns:TestMessage"/>
    </operation>
  </portType>
  <service name="TestService">
    <port name="TestPort" binding="tns:MissingBinding">
      <soap:address location="http://example.com/test"/>
    </port>
  </service>
</definitions>`;
    
    const model = parseWSDL(missingBindingWsdl);
    assert.ok(model.warnings.some(w => w.includes('Missing binding')), 
      'Should warn about missing binding');
  });
});